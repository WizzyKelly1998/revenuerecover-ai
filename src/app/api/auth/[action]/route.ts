import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { clientIp, withApi, type RouteParams } from "@/lib/api/handler";
import { changePasswordSchema, forgotPasswordSchema, loginSchema, mfaCodeSchema, mfaLoginSchema, passwordConfirmSchema, profileSchema, resetPasswordSchema, signupSchema } from "@/lib/api/schemas";
import { ensureCsrfCookie } from "@/lib/auth/csrf";
import { clearSessionCookie, resolveSession, revokeAllSessions, revokeSessionByToken, SESSION_COOKIE, setSessionCookie, switchActiveOrganization } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { notFound, badRequest } from "@/lib/errors";
import { RULES } from "@/lib/rate-limit";
import * as auth from "@/services/auth.service";
import { listUserOrganizations } from "@/services/organization.service";
import { deleteUserAccount } from "@/services/privacy.service";
import { listUserSessions } from "@/services/settings.service";
import { fingerprint } from "@/lib/crypto";

/**
 * Authentication endpoints. One file, dispatched on the `action` segment so the auth surface is
 * reviewable in a single place:
 *
 *   POST /api/auth/signup | login | mfa | logout | logout-all | forgot-password | reset-password
 *        /api/auth/verify-email | resend-verification | change-password
 *        /api/auth/mfa-enroll | mfa-confirm | mfa-disable | switch-organization | delete-account
 *   GET  /api/auth/me | csrf | sessions
 *   PATCH /api/auth/me
 */

const meta = (req: NextRequest, requestId: string) => ({ ip: clientIp(req), userAgent: req.headers.get("user-agent"), requestId });

function sessionResponse(req: NextRequest, token: string, data: unknown) {
  const res = NextResponse.json({ data });
  setSessionCookie(res, token);
  ensureCsrfCookie(req, res);
  return res;
}

const handlers: Record<string, (req: NextRequest, ctx: RouteParams) => Promise<Response>> = {
  csrf: withApi({ auth: "none" }, async ({ req }) => {
    const res = NextResponse.json({ data: { ok: true } });
    const token = ensureCsrfCookie(req, res);
    return NextResponse.json({ data: { token } }, { headers: res.headers });
  }),

  signup: withApi({ auth: "none", body: signupSchema, rateLimit: { rule: RULES.signupIp, name: "signup" } }, async ({ req, body, requestId }) => {
    const { sessionToken, userId } = await auth.signup(body, meta(req, requestId));
    return sessionResponse(req, sessionToken, { userId, verificationRequired: true });
  }),

  login: withApi({ auth: "none", body: loginSchema }, async ({ req, body, requestId }) => {
    const result = await auth.login(body, meta(req, requestId));
    if (result.kind === "mfa_required") return NextResponse.json({ data: { mfaRequired: true, mfaToken: result.mfaToken } });
    return sessionResponse(req, result.sessionToken, { userId: result.userId, organizationId: result.organizationId });
  }),

  mfa: withApi({ auth: "none", body: mfaLoginSchema }, async ({ req, body, requestId }) => {
    const result = await auth.completeMfaLogin(body, meta(req, requestId));
    if (result.kind !== "session") throw badRequest();
    return sessionResponse(req, result.sessionToken, { userId: result.userId, organizationId: result.organizationId });
  }),

  logout: withApi({ auth: "none" }, async ({ req, requestId }) => {
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    const session = await resolveSession(token);
    if (token) await revokeSessionByToken(token);
    if (session) await audit({ organizationId: session.organization?.id ?? (null as unknown as string), userId: session.user.id, ipAddress: clientIp(req), userAgentHash: fingerprint(req.headers.get("user-agent")), actorLabel: session.user.email }, "auth.logout", { metadata: { requestId } });
    const res = NextResponse.json({ data: { ok: true } });
    clearSessionCookie(res);
    return res;
  }),

  "logout-all": withApi({ requireVerifiedEmail: false, requireOrg: false }, async ({ req, session }) => {
    const n = await revokeAllSessions(session!.user.id, session!.session.id);
    await audit({ organizationId: session!.organization?.id ?? (null as unknown as string), userId: session!.user.id, ipAddress: clientIp(req), userAgentHash: fingerprint(req.headers.get("user-agent")), actorLabel: session!.user.email }, "auth.logout_all", { metadata: { revoked: n } });
    return { revoked: n };
  }),

  "verify-email": withApi({ auth: "none", body: z.object({ token: z.string().min(20) }) }, async ({ req, body, requestId }) => auth.verifyEmail(body.token, meta(req, requestId))),

  "verify-email-code": withApi({ requireVerifiedEmail: false, requireOrg: false, body: z.object({ code: z.string().trim().min(6).max(8) }) }, async ({ req, body, session, requestId }) => auth.verifyEmailCode(session!.user.id, body.code, meta(req, requestId))),

  "resend-verification": withApi({ requireVerifiedEmail: false, requireOrg: false }, async ({ req, session, requestId }) => {
    await auth.resendVerification(session!.user.id, meta(req, requestId));
    return { ok: true };
  }),

  "forgot-password": withApi({ auth: "none", body: forgotPasswordSchema }, async ({ req, body, requestId }) => {
    await auth.requestPasswordReset(body.email, meta(req, requestId));
    return { ok: true };
  }),

  "reset-password": withApi({ auth: "none", body: resetPasswordSchema }, async ({ req, body, requestId }) => {
    await auth.resetPassword(body, meta(req, requestId));
    return { ok: true };
  }),

  "change-password": withApi({ requireOrg: false, body: changePasswordSchema }, async ({ req, body, session, requestId }) => {
    await auth.changePassword(session!.user.id, body, meta(req, requestId), session!.session.id);
    return { ok: true };
  }),

  "mfa-enroll": withApi({ requireOrg: false }, async ({ session }) => auth.beginMfaEnrollment(session!.user.id)),

  "mfa-confirm": withApi({ requireOrg: false, body: mfaCodeSchema }, async ({ req, body, session, requestId }) => auth.confirmMfaEnrollment(session!.user.id, body.code, meta(req, requestId))),

  "mfa-disable": withApi({ requireOrg: false, body: passwordConfirmSchema }, async ({ req, body, session, requestId }) => {
    await auth.disableMfa(session!.user.id, body.password, meta(req, requestId));
    return { ok: true };
  }),

  "switch-organization": withApi({ requireOrg: false, body: z.object({ organizationId: z.string().uuid() }) }, async ({ body, session }) => {
    const orgs = await listUserOrganizations(session!.user.id);
    if (!orgs.some((o) => o.id === body.organizationId)) throw notFound("Organization not found");
    await switchActiveOrganization(session!.session.id, body.organizationId);
    const db = await getDb();
    await db.update(schema.users).set({ defaultOrganizationId: body.organizationId }).where(eq(schema.users.id, session!.user.id));
    return { ok: true };
  }),

  "delete-account": withApi({ requireOrg: false, body: passwordConfirmSchema }, async ({ req, body, session, requestId }) => {
    // Re-authenticate before an irreversible action.
    const result = await auth.login({ email: session!.user.email, password: body.password }, meta(req, requestId));
    if (result.kind === "session") await revokeSessionByToken(result.sessionToken);
    await deleteUserAccount(session!.user.id);
    const res = NextResponse.json({ data: { ok: true } });
    clearSessionCookie(res);
    return res;
  }),

  me: withApi({ requireVerifiedEmail: false, requireOrg: false }, async ({ req, session }) => {
    if (req.method === "PATCH") {
      const parsed = profileSchema.safeParse(await req.json().catch(() => ({})));
      if (!parsed.success) throw badRequest("Invalid profile");
      const db = await getDb();
      const { normalizePhone } = await import("@/lib/phone");
      await db
        .update(schema.users)
        .set({ ...parsed.data, phone: parsed.data.phone ? normalizePhone(parsed.data.phone) : parsed.data.phone === null ? null : undefined, updatedAt: new Date() })
        .where(eq(schema.users.id, session!.user.id));
    }
    const orgs = await listUserOrganizations(session!.user.id);
    const db = await getDb();
    const fresh = await db.query.users.findFirst({ where: eq(schema.users.id, session!.user.id), columns: { passwordHash: false } });
    const [pwRow, linked] = await Promise.all([
      db.query.users.findFirst({ where: eq(schema.users.id, session!.user.id), columns: { passwordHash: true } }),
      db.query.oauthAccounts.findMany({ where: eq(schema.oauthAccounts.userId, session!.user.id), columns: { provider: true, email: true } }),
    ]);
    const { permissionsForRole } = await import("@/lib/rbac/permissions");
    return {
      user: fresh,
      auth: { hasPassword: Boolean(pwRow?.passwordHash), providers: linked.map((l) => ({ provider: l.provider, email: l.email })) },
      organization: session!.organization ? { id: session!.organization.id, name: session!.organization.name, slug: session!.organization.slug, industry: session!.organization.industry, isDemo: session!.organization.isDemo, timezone: session!.organization.timezone, onboardingStep: session!.organization.onboardingStep, onboardingCompletedAt: session!.organization.onboardingCompletedAt } : null,
      role: session!.role,
      permissions: session!.role ? permissionsForRole(session!.role) : [],
      organizations: orgs,
      mfaVerified: Boolean(session!.session.mfaVerifiedAt),
    };
  }),

  sessions: withApi({ requireOrg: false }, async ({ session }) => {
    const rows = await listUserSessions(session!.user.id);
    return rows.map((r) => ({ ...r, current: r.id === session!.session.id }));
  }),
};

async function dispatch(req: NextRequest, ctx: RouteParams) {
  const { action } = await ctx.params;
  const h = handlers[action];
  if (!h) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown auth action" } }, { status: 404 });
  return h(req, ctx);
}

export const GET = dispatch;
export const POST = dispatch;
export const PATCH = dispatch;
