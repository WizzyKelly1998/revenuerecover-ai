import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { ADMIN_SESSION_COOKIE, adminIpAllowed, resolveAdminSession, type AdminContext } from "@/lib/auth/admin-session";
import { verifyCsrf } from "@/lib/auth/csrf";
import { AppError, forbidden, isAppError, rateLimited, unauthorized, validationError } from "@/lib/errors";
import { captureException } from "@/lib/observability/errors";
import { rateLimit, RULES } from "@/lib/rate-limit";
import { clientIp } from "./handler";

/**
 * Admin-realm wrapper. Differences from `withApi`: separate cookie + table, MFA must be verified
 * on the session (except the login/mfa endpoints themselves), optional IP allow-list, tighter
 * rate limit, SameSite=strict cookie, and every request is logged with the admin id.
 */
export interface AdminApiOptions<B extends z.ZodTypeAny | undefined> {
  /** "none" for login; "password" for the MFA step (session exists, MFA not yet verified); "full" otherwise. */
  auth?: "none" | "password" | "full";
  roles?: AdminContext["role"][];
  body?: B;
}

type Infer<T> = T extends z.ZodTypeAny ? z.infer<T> : undefined;

export function withAdminApi<B extends z.ZodTypeAny | undefined = undefined>(
  options: AdminApiOptions<B>,
  handler: (c: { req: NextRequest; admin: AdminContext | null; body: Infer<B>; params: Record<string, string>; ip: string | null; requestId: string }) => Promise<Response | unknown>,
) {
  const auth = options.auth ?? "full";
  return async function route(req: NextRequest, params: Record<string, string> = {}): Promise<Response> {
    const requestId = randomUUID();
    const ip = clientIp(req);
    try {
      if (!adminIpAllowed(ip)) throw forbidden("Not available from this network");
      const rl = await rateLimit(`admin:${ip ?? "unknown"}`, RULES.admin);
      if (!rl.allowed) throw rateLimited();

      let admin: AdminContext | null = null;
      if (auth !== "none") {
        admin = await resolveAdminSession(req.cookies.get(ADMIN_SESSION_COOKIE)?.value, ip);
        if (!admin) throw unauthorized("Admin sign-in required");
        if (auth === "full" && !admin.mfaVerified) throw new AppError("FORBIDDEN", "Two-factor verification required", { reason: "MFA_REQUIRED" });
        if (options.roles && !options.roles.includes(admin.role)) throw forbidden("Insufficient admin role");
      }
      if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !verifyCsrf(req)) throw forbidden("Invalid CSRF token");

      let body: unknown;
      if (options.body) {
        const raw = await req.json().catch(() => {
          throw validationError("Body must be valid JSON");
        });
        const parsed = options.body.safeParse(raw);
        if (!parsed.success) throw validationError("Validation failed", parsed.error.flatten().fieldErrors);
        body = parsed.data;
      }
      const result = await handler({ req, admin, body: body as Infer<B>, params, ip, requestId });
      if (result instanceof Response) return result;
      return NextResponse.json({ data: result ?? null }, { headers: { "x-request-id": requestId, "cache-control": "no-store" } });
    } catch (err) {
      if (isAppError(err)) return NextResponse.json({ error: { code: err.code, message: err.message, details: err.details, requestId } }, { status: err.status });
      captureException(err, { requestId, route: req.nextUrl.pathname, realm: "admin" });
      return NextResponse.json({ error: { code: "INTERNAL", message: "Something went wrong.", requestId } }, { status: 500 });
    }
  };
}
