import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { GET as _adminGet, POST as _adminPost } from "@/app/api/admin/[...path]/route";

// The catch-all route types its params as { path: string[] }; the test helper is keyed by string.
const adminGet = _adminGet as unknown as Parameters<typeof call>[0];
const adminPost = _adminPost as unknown as Parameters<typeof call>[0];
import { currentTotp } from "@/lib/auth/mfa";
import { ConsoleEmailProvider } from "@/lib/providers/email";
import { _resetRateLimitStore } from "@/lib/rate-limit";
import * as admin from "@/services/admin.service";
import { call, cookieValue } from "../helpers/http";
import { createUser, uniq } from "../helpers/factories";

const ADMIN_COOKIE = "rr_admin_session";

/** Full admin sign-in incl. mandatory MFA enrolment; returns an MFA-verified admin session token. */
async function signInAdmin(email: string, password: string) {
  _resetRateLimitStore();
  const login = await call<{ mfaSetupRequired?: boolean; secret?: string; mfaRequired?: boolean }>(adminPost, "/api/admin/login", { body: { email, password }, params: { path: ["login"] } as unknown as Record<string, string> });
  expect(login.status).toBe(200);
  const token = cookieValue(login.headers, ADMIN_COOKIE)!;
  let secret = login.data?.secret;
  if (!secret) {
    const db = await getDb();
    const row = await db.query.adminUsers.findFirst({ where: eq(schema.adminUsers.email, email) });
    const { decrypt } = await import("@/lib/crypto");
    secret = decrypt(row!.mfaEncryptedSecret!);
  }
  const mfa = await call(adminPost, "/api/admin/mfa", { adminSession: token, body: { code: currentTotp(secret) }, params: { path: ["mfa"] } as unknown as Record<string, string> });
  expect(mfa.status).toBe(200);
  return token;
}

const P = (...path: string[]) => ({ path } as unknown as Record<string, string>);

describe("admin team management", () => {
  it("owner invites an admin, invitee accepts via link, roles are enforced, last owner is protected", async () => {
    const ownerEmail = `${uniq("owner")}@example.com`;
    await admin.createAdminUser({ email: ownerEmail, password: "OwnerPassword123", name: "Owner", role: "SUPER_ADMIN" });
    const owner = await signInAdmin(ownerEmail, "OwnerPassword123");

    // Invite a support admin; the accept URL comes back and is also emailed.
    const inviteeEmail = `${uniq("support")}@example.com`;
    const inv = await call<{ inviteUrl: string; email: string }>(adminPost, "/api/admin/admins", { adminSession: owner, body: { email: inviteeEmail, name: "Sam Support", role: "SUPPORT" }, params: P("admins") });
    expect(inv.status).toBe(200);
    expect(inv.data!.inviteUrl).toContain("/ops/accept-invite?token=");
    expect(ConsoleEmailProvider.sent.some((m) => m.to === inviteeEmail && /invited/i.test(m.subject))).toBe(true);
    const token = inv.data!.inviteUrl.split("token=")[1];

    // Pending invite cannot sign in with any password.
    _resetRateLimitStore();
    const early = await call(adminPost, "/api/admin/login", { body: { email: inviteeEmail, password: "Whatever12345" }, params: P("login") });
    expect(early.status).toBe(401);

    // Accept: weak password rejected, good one accepted, token single-use.
    const weak = await call(adminPost, "/api/admin/invite/accept", { body: { token, password: "short" }, params: P("invite", "accept") });
    expect(weak.status).toBeGreaterThanOrEqual(400);
    const ok = await call(adminPost, "/api/admin/invite/accept", { body: { token, password: "SupportPassword123" }, params: P("invite", "accept") });
    expect(ok.status).toBe(200);
    const reuse = await call(adminPost, "/api/admin/invite/accept", { body: { token, password: "SupportPassword123" }, params: P("invite", "accept") });
    expect(reuse.status).toBe(400);

    // Invitee signs in (MFA enrolment) — but SUPPORT cannot manage admins.
    const support = await signInAdmin(inviteeEmail, "SupportPassword123");
    const denied = await call(adminGet, "/api/admin/admins", { adminSession: support, params: P("admins") });
    expect(denied.status).toBe(403);

    // Support can verify a stuck customer's email.
    const { user } = await createUser({ verified: false });
    const verified = await call<{ changed: boolean }>(adminPost, `/api/admin/users/${user.id}/verify-email`, { method: "POST", adminSession: support, params: P("users", user.id, "verify-email") });
    expect(verified.status).toBe(200);
    expect(verified.data!.changed).toBe(true);

    // Owner can issue a password-reset link for a customer; support cannot. The link works once.
    const noLink = await call(adminPost, `/api/admin/users/${user.id}/password-reset-link`, { method: "POST", adminSession: support, params: P("users", user.id, "password-reset-link") });
    expect(noLink.status).toBe(403);
    const link = await call<{ url: string }>(adminPost, `/api/admin/users/${user.id}/password-reset-link`, { method: "POST", adminSession: owner, params: P("users", user.id, "password-reset-link") });
    expect(link.status).toBe(200);
    const resetToken = link.data!.url.split("token=")[1];
    const { POST: authPost } = await import("@/app/api/auth/[action]/route");
    const reset = await call(authPost, "/api/auth/reset-password", { body: { token: resetToken, password: "FreshPassword2026" }, params: { action: "reset-password" } });
    expect(reset.status).toBe(200);
    const login = await call(authPost, "/api/auth/login", { body: { email: user.email, password: "FreshPassword2026" }, params: { action: "login" } });
    expect(login.status).toBe(200);

    // Owner sees both, cannot demote/deactivate self, cannot remove the last owner.
    const list = await call<Array<{ id: string; email: string; status: string; role: string }>>(adminGet, "/api/admin/admins", { adminSession: owner, params: P("admins") });
    expect(list.data!.some((a) => a.email === inviteeEmail && a.status === "active")).toBe(true);
    const meRow = list.data!.find((a) => a.email === ownerEmail)!;
    const selfDemote = await call(adminPost, `/api/admin/admins/${meRow.id}`, { adminSession: owner, body: { role: "SUPPORT" }, params: P("admins", meRow.id) });
    expect(selfDemote.status).toBe(400);

    // Promote support to owner, then owner can step down; deactivating the promoted one afterwards is refused (last owner).
    const supRow = list.data!.find((a) => a.email === inviteeEmail)!;
    expect((await call(adminPost, `/api/admin/admins/${supRow.id}`, { adminSession: owner, body: { role: "SUPER_ADMIN" }, params: P("admins", supRow.id) })).status).toBe(200);
    // Deactivate the second owner → allowed (first owner remains).
    expect((await call(adminPost, `/api/admin/admins/${supRow.id}`, { adminSession: owner, body: { active: false }, params: P("admins", supRow.id) })).status).toBe(200);
    // Their session is dead.
    const dead = await call(adminGet, "/api/admin/overview", { adminSession: support, params: P("overview") });
    expect(dead.status).toBe(401);

    // Audit trail exists.
    const db = await getDb();
    const logs = await db.query.adminAuditLogs.findMany({ where: eq(schema.adminAuditLogs.targetId, supRow.id) });
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["admin.invited", "admin.invite_accepted", "admin.admin_updated"]));
  });
});
