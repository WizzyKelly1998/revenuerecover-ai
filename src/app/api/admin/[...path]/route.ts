import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withAdminApi } from "@/lib/api/admin-handler";
import type { RouteParams } from "@/lib/api/handler";
import { ADMIN_SESSION_COOKIE, clearAdminCookie, revokeAdminSession, setAdminCookie } from "@/lib/auth/admin-session";
import { ensureCsrfCookie } from "@/lib/auth/csrf";
import * as admin from "@/services/admin.service";
import { AppError } from "@/lib/errors";
import { rateLimit, RULES } from "@/lib/rate-limit";

/**
 * Platform admin API. All routes live under /api/admin/* and use the admin realm only.
 *
 *   POST login | mfa | logout
 *   GET  me | overview | organizations | organizations/:id | users | jobs | webhooks | audit | security | flags | settings | ai-usage | support
 *   POST organizations/:id/subscription | organizations/:id/suspend | users/:id/unlock | users/:id/verify-email | users/:id/revoke-sessions | jobs/:id/retry | flags/:key | settings/:key | support/:key/resolve
 *   GET  admins · POST admins | admins/:id | admins/:id/resend-invite | admins/:id/reset-mfa (SUPER_ADMIN) · POST invite/accept (public, token)
 */
type H = (req: NextRequest, params: Record<string, string>) => Promise<Response>;

const routes: Array<{ method: string; pattern: RegExp; keys: string[]; handler: H }> = [];
function route(method: string, path: string, handler: H) {
  const keys: string[] = [];
  const pattern = new RegExp("^" + path.replace(/:([a-zA-Z]+)/g, (_, k) => {
    keys.push(k);
    return "([^/]+)";
  }) + "$");
  routes.push({ method, pattern, keys, handler });
}

const pageQ = (req: NextRequest) => ({ search: req.nextUrl.searchParams.get("search") ?? undefined, page: Number(req.nextUrl.searchParams.get("page") ?? 1), pageSize: Number(req.nextUrl.searchParams.get("pageSize") ?? 25) });

route("POST", "login", withAdminApi({ auth: "none", body: z.object({ email: z.string().email(), password: z.string().min(1) }) }, async ({ req, body, ip }) => {
  const result = await admin.adminLogin(body, { ip, userAgent: req.headers.get("user-agent") });
  const res = NextResponse.json({ data: result.kind === "ok" ? { ok: true } : result.kind === "mfa_required" ? { mfaRequired: true } : { mfaSetupRequired: true, otpauthUrl: result.otpauthUrl, secret: result.secret } });
  setAdminCookie(res, result.token);
  ensureCsrfCookie(req, res);
  return res;
}));

route("POST", "mfa", withAdminApi({ auth: "password", body: z.object({ code: z.string().min(6).max(12) }) }, async ({ admin: a, body }) => admin.adminVerifyMfa(a!, body.code)));

route("POST", "logout", withAdminApi({ auth: "password" }, async ({ req, admin: a }) => {
  const token = req.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  if (token) await revokeAdminSession(token);
  await admin.adminAudit(a, "admin.logout");
  const res = NextResponse.json({ data: { ok: true } });
  clearAdminCookie(res);
  return res;
}));

route("GET", "me", withAdminApi({ auth: "password" }, async ({ admin: a }) => ({ id: a!.adminId, email: a!.email, name: a!.name, role: a!.role, mfaVerified: a!.mfaVerified })));
route("GET", "overview", withAdminApi({}, async () => admin.getAdminOverview()));
route("GET", "organizations", withAdminApi({}, async ({ req }) => admin.adminListOrganizations(pageQ(req))));
route("GET", "organizations/:id", withAdminApi({}, async ({ params }) => admin.adminGetOrganization(params.id)));
route("POST", "organizations/:id/subscription", withAdminApi({ body: z.object({ planCode: z.enum(["STARTER", "BUSINESS", "PRO"]).optional(), status: z.enum(["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED", "UNPAID", "INCOMPLETE", "INCOMPLETE_EXPIRED", "PAUSED"]).optional(), trialEndsAt: z.coerce.date().nullable().optional() }) }, async ({ admin: a, params, body }) => admin.adminSetSubscription(a!, params.id, body)));
route("POST", "organizations/:id/suspend", withAdminApi({ body: z.object({ suspend: z.boolean() }) }, async ({ admin: a, params, body }) => {
  await admin.adminSuspendOrganization(a!, params.id, body.suspend);
  return { ok: true };
}));
route("GET", "users", withAdminApi({}, async ({ req }) => admin.adminListUsers(pageQ(req))));
route("POST", "users/:id/unlock", withAdminApi({}, async ({ admin: a, params }) => {
  await admin.adminUnlockUser(a!, params.id);
  return { ok: true };
}));
route("POST", "users/:id/password-reset-link", withAdminApi({ roles: ["SUPER_ADMIN"] }, async ({ admin: a, params }) => admin.adminIssuePasswordResetLink(a!, params.id)));
route("POST", "users/:id/verify-email", withAdminApi({}, async ({ admin: a, params }) => admin.adminVerifyUserEmail(a!, params.id)));
route("GET", "admins", withAdminApi({ roles: ["SUPER_ADMIN"] }, async () => admin.adminListAdmins()));
route("POST", "admins", withAdminApi({ roles: ["SUPER_ADMIN"], body: z.object({ email: z.string().email(), name: z.string().trim().min(1).max(80), role: z.enum(["SUPER_ADMIN", "SUPPORT", "READ_ONLY"]) }) }, async ({ admin: a, body }) => admin.adminInvite(a!, body)));
route("POST", "admins/:id", withAdminApi({ roles: ["SUPER_ADMIN"], body: z.object({ role: z.enum(["SUPER_ADMIN", "SUPPORT", "READ_ONLY"]).optional(), active: z.boolean().optional() }) }, async ({ admin: a, params, body }) => {
  await admin.adminUpdateAdmin(a!, params.id, body);
  return { ok: true };
}));
route("POST", "admins/:id/resend-invite", withAdminApi({ roles: ["SUPER_ADMIN"] }, async ({ admin: a, params }) => admin.adminResendInvite(a!, params.id)));
route("POST", "admins/:id/reset-mfa", withAdminApi({ roles: ["SUPER_ADMIN"] }, async ({ admin: a, params }) => {
  await admin.adminResetMfa(a!, params.id);
  return { ok: true };
}));
route("POST", "invite/accept", withAdminApi({ auth: "none", body: z.object({ token: z.string().min(20), password: z.string().min(10).max(256) }) }, async ({ body, ip }) => {
  const rl = await rateLimit(`admin-invite:${ip ?? "unknown"}`, RULES.adminLogin);
  if (!rl.allowed) throw new AppError("RATE_LIMITED", "Too many attempts. Wait 15 minutes.");
  return admin.adminAcceptInvite(body.token, body.password, { ip });
}));
route("POST", "users/:id/revoke-sessions", withAdminApi({}, async ({ admin: a, params }) => ({ revoked: await admin.adminRevokeUserSessions(a!, params.id) })));
route("GET", "jobs", withAdminApi({}, async () => admin.adminListFailedJobs()));
route("POST", "jobs/:id/retry", withAdminApi({}, async ({ admin: a, params }) => {
  await admin.adminRetryJob(a!, params.id);
  return { ok: true };
}));
route("GET", "webhooks", withAdminApi({}, async ({ req }) => admin.adminListWebhookEvents({ status: (req.nextUrl.searchParams.get("status") as "FAILED" | null) ?? undefined })));
route("GET", "audit", withAdminApi({}, async () => admin.adminListAuditLogs()));
route("GET", "security", withAdminApi({}, async () => admin.adminListSecurityEvents()));
route("GET", "flags", withAdminApi({}, async () => admin.adminListFeatureFlags()));
route("POST", "flags/:key", withAdminApi({ body: z.object({ enabled: z.boolean().optional(), description: z.string().max(200).optional(), overrides: z.record(z.string(), z.boolean()).optional() }) }, async ({ admin: a, params, body }) => admin.adminSetFeatureFlag(a!, params.key, body)));
route("GET", "settings", withAdminApi({}, async () => admin.adminListSettings()));
route("POST", "settings/:key", withAdminApi({ body: z.object({ value: z.unknown() }) }, async ({ admin: a, params, body }) => {
  await admin.adminSetSetting(a!, params.key, body.value);
  return { ok: true };
}));
route("GET", "ai-usage", withAdminApi({}, async () => admin.adminAiUsage()));
route("GET", "support", withAdminApi({}, async () => admin.adminListSupportInquiries()));
route("POST", "support/:key/resolve", withAdminApi({}, async ({ admin: a, params }) => {
  await admin.adminResolveSupportInquiry(a!, decodeURIComponent(params.key));
  return { ok: true };
}));

async function dispatch(req: NextRequest, ctx: RouteParams<{ path: string[] }>) {
  const { path } = await ctx.params;
  const joined = Array.isArray(path) ? path.join("/") : String(path);
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = joined.match(r.pattern);
    if (!m) continue;
    const params: Record<string, string> = {};
    r.keys.forEach((k, i) => (params[k] = m[i + 1]));
    return r.handler(req, params);
  }
  return NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown admin route" } }, { status: 404 });
}

export const GET = dispatch;
export const POST = dispatch;
