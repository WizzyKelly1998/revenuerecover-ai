import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { verifyCsrf } from "@/lib/auth/csrf";
import { SESSION_COOKIE, resolveSession, type ResolvedSession } from "@/lib/auth/session";
import { resolveApiKey } from "@/lib/auth/api-keys";
import { AppError, isAppError, rateLimited, unauthorized, validationError, forbidden } from "@/lib/errors";
import { fingerprint } from "@/lib/crypto";
import type { Permission } from "@/lib/rbac/permissions";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";
import { rateLimit, RULES, type RateLimitRule } from "@/lib/rate-limit";
import { logger } from "@/lib/observability/logger";
import { captureException } from "@/lib/observability/errors";
import { recordRequestMetric } from "@/lib/observability/metrics";

export type AuthMode = "none" | "session" | "session-or-apikey";

export interface ApiOptions<B extends z.ZodTypeAny | undefined, Q extends z.ZodTypeAny | undefined> {
  auth?: AuthMode;
  /** When set, the request must carry an active organization membership with this permission. */
  permission?: Permission;
  /** Require an active organization even without a specific permission (default true for session auth). */
  requireOrg?: boolean;
  requireVerifiedEmail?: boolean;
  body?: B;
  query?: Q;
  rateLimit?: { rule: RateLimitRule; keyBy?: "ip" | "user" | "org"; name?: string };
  /** Max body bytes. Default 256 KB. */
  maxBodyBytes?: number;
  /** CSRF (origin check + double-submit token) is enforced by default on every mutating browser request. Only webhooks opt out. */
  csrf?: boolean;
}

export interface ApiContext<B, Q> {
  req: NextRequest;
  requestId: string;
  ip: string | null;
  params: Record<string, string>;
  body: B;
  query: Q;
  session: ResolvedSession | null;
  /** Present whenever auth resolved to an organization (session with active org, or API key). */
  ctx: TenantContext | null;
  /** Same as ctx but throws if absent. */
  tenant(): TenantContext;
}

type Infer<T> = T extends z.ZodTypeAny ? z.infer<T> : undefined;

export type RouteParams<P = Record<string, string>> = { params: Promise<P> };

export function clientIp(req: NextRequest): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? null;
}

function errorResponse(err: AppError, requestId: string): NextResponse {
  return NextResponse.json(
    { error: { code: err.code, message: err.message, details: err.details ?? undefined, requestId } },
    { status: err.status, headers: { "x-request-id": requestId } },
  );
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function withApi<B extends z.ZodTypeAny | undefined = undefined, Q extends z.ZodTypeAny | undefined = undefined>(
  options: ApiOptions<B, Q>,
  handler: (c: ApiContext<Infer<B>, Infer<Q>>) => Promise<Response | unknown>,
) {
  const auth = options.auth ?? "session";
  return async function route(req: NextRequest, routeCtx?: RouteParams): Promise<Response> {
    const started = Date.now();
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const ip = clientIp(req);
    const params = routeCtx ? await routeCtx.params : {};
    let session: ResolvedSession | null = null;
    let ctx: TenantContext | null = null;
    let status = 200;

    try {
      // ---- body size guard ---------------------------------------------------------------
      const maxBytes = options.maxBodyBytes ?? 256 * 1024;
      const len = Number(req.headers.get("content-length") ?? "0");
      if (len > maxBytes) throw new AppError("PAYLOAD_TOO_LARGE", "Request body too large");

      // ---- authentication ----------------------------------------------------------------
      let viaApiKey = false;
      if (auth !== "none") {
        const bearer = req.headers.get("authorization");
        if (auth === "session-or-apikey" && bearer?.startsWith("Bearer ")) {
          const resolved = await resolveApiKey(bearer.slice(7).trim(), { requestId, ip, userAgent: req.headers.get("user-agent") });
          if (!resolved) throw unauthorized("Invalid API key");
          ctx = resolved;
          viaApiKey = true;
        } else {
          session = await resolveSession(req.cookies.get(SESSION_COOKIE)?.value);
          if (!session) throw unauthorized();
          if ((options.requireVerifiedEmail ?? true) && !session.user.emailVerifiedAt) {
            throw new AppError("FORBIDDEN", "Please verify your email address first.", { reason: "EMAIL_NOT_VERIFIED" });
          }
          if (session.membership && session.organization) {
            ctx = {
              organizationId: session.organization.id,
              userId: session.user.id,
              role: session.membership.role,
              requestId,
              ipAddress: ip,
              userAgentHash: fingerprint(req.headers.get("user-agent")),
              isDemo: session.organization.isDemo,
              actorLabel: `${session.user.firstName} ${session.user.lastName}`.trim(),
            };
          }
        }

        const needsOrg = options.requireOrg ?? (Boolean(options.permission) || auth === "session-or-apikey");
        if (needsOrg && !ctx) throw forbidden("No active organization. Create or select a business first.");
        if (options.permission) {
          if (!ctx) throw forbidden();
          requirePermission(ctx, options.permission);
        }

      }

      // ---- CSRF: every mutating browser request, including pre-auth ones (login CSRF) -------
      const wantsCsrf = options.csrf ?? true;
      if (wantsCsrf && !viaApiKey && MUTATING.has(req.method) && !verifyCsrf(req)) {
        throw forbidden("Invalid CSRF token");
      }

      // ---- rate limiting -----------------------------------------------------------------
      if (options.rateLimit) {
        const { rule, keyBy = "ip", name = "route" } = options.rateLimit;
        const keyPart = keyBy === "user" ? (session?.user.id ?? ctx?.userId ?? ip) : keyBy === "org" ? (ctx?.organizationId ?? ip) : ip;
        const result = await rateLimit(`${name}:${keyBy}:${keyPart ?? "unknown"}`, rule);
        if (!result.allowed) throw rateLimited();
      } else if (auth !== "none") {
        const rule = viaApiKeyRule(ctx, session);
        const key = session ? `api:user:${session.user.id}` : `api:key:${ctx?.organizationId}`;
        const result = await rateLimit(key, rule);
        if (!result.allowed) throw rateLimited();
      }

      // ---- validation ----------------------------------------------------------------------
      let body: unknown = undefined;
      if (options.body) {
        let raw: unknown;
        try {
          raw = await req.json();
        } catch {
          throw validationError("Body must be valid JSON");
        }
        const parsed = options.body.safeParse(raw);
        if (!parsed.success) throw validationError("Validation failed", flattenZod(parsed.error));
        body = parsed.data;
      }
      let query: unknown = undefined;
      if (options.query) {
        const raw: Record<string, string> = {};
        req.nextUrl.searchParams.forEach((v, k) => {
          raw[k] = v;
        });
        const parsed = options.query.safeParse(raw);
        if (!parsed.success) throw validationError("Invalid query parameters", flattenZod(parsed.error));
        query = parsed.data;
      }

      const result = await handler({
        req,
        requestId,
        ip,
        params,
        body: body as Infer<B>,
        query: query as Infer<Q>,
        session,
        ctx,
        tenant() {
          if (!ctx) throw forbidden("No active organization");
          return ctx;
        },
      });

      if (result instanceof Response) {
        status = result.status;
        result.headers.set("x-request-id", requestId);
        return result;
      }
      return NextResponse.json({ data: result ?? null }, { headers: { "x-request-id": requestId } });
    } catch (err) {
      if (isAppError(err)) {
        status = err.status;
        if (err.status >= 500) captureException(err, { requestId, route: req.nextUrl.pathname });
        else logger.debug({ requestId, code: err.code, route: req.nextUrl.pathname }, "request rejected");
        return errorResponse(err, requestId);
      }
      status = 500;
      captureException(err, { requestId, route: req.nextUrl.pathname, organizationId: ctx?.organizationId });
      return errorResponse(new AppError("INTERNAL", "Something went wrong. Our team has been notified."), requestId);
    } finally {
      void recordRequestMetric({
        route: req.nextUrl.pathname,
        method: req.method,
        statusCode: status,
        durationMs: Date.now() - started,
        organizationId: ctx?.organizationId ?? null,
      });
    }
  };
}

function viaApiKeyRule(ctx: TenantContext | null, session: ResolvedSession | null): RateLimitRule {
  return session ? RULES.apiSession : ctx ? RULES.apiKey : RULES.apiSession;
}

function flattenZod(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/** Helper for handlers that want an explicit JSON response with a status code. */
export function json(data: unknown, init?: ResponseInit): NextResponse {
  return NextResponse.json({ data }, init);
}
