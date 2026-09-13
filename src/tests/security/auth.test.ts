import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[action]/route";
import { GET as orgsGet, POST as orgsPost } from "@/app/api/v1/organizations/route";
import { ConsoleEmailProvider } from "@/lib/providers/email";
import { currentTotp } from "@/lib/auth/mfa";
import { sha256 } from "@/lib/crypto";
import { _resetRateLimitStore } from "@/lib/rate-limit";
import { call, cookieValue } from "../helpers/http";
import { createUser, uniq } from "../helpers/factories";

const SESSION = "rr_session";

describe("authentication", () => {
  it("verifies with the 6-digit code from the email, rate-limits guesses, and invalidates the link", async () => {
    _resetRateLimitStore();
    const email = `${uniq("code")}@example.com`;
    const res = await call(authPost, "/api/auth/signup", { body: { email, password: "CorrectHorse42!", firstName: "Cody", lastName: "Owner", acceptTerms: true }, params: { action: "signup" } });
    const token = cookieValue(res.headers, SESSION);
    const mail = [...ConsoleEmailProvider.sent].reverse().find((m) => m.to === email)!;
    const code = mail.subject.match(/^(\d{6}) is your/)![1];
    expect(mail.text).toContain(code);
    const link = mail.text.match(/token=([A-Za-z0-9_-]+)/)![1];

    // Wrong guesses are rejected and counted.
    for (let i = 0; i < 5; i++) {
      const bad = await call(authPost, "/api/auth/verify-email-code", { session: token, body: { code: "000000" }, params: { action: "verify-email-code" } });
      expect(bad.status).toBe(400);
    }
    const limited = await call(authPost, "/api/auth/verify-email-code", { session: token, body: { code }, params: { action: "verify-email-code" } });
    expect(limited.status).toBe(429);
    _resetRateLimitStore();

    const ok = await call(authPost, "/api/auth/verify-email-code", { session: token, body: { code: `${code.slice(0, 3)} ${code.slice(3)}` }, params: { action: "verify-email-code" } });
    expect(ok.status).toBe(200);
    const me = await call<{ user: { emailVerifiedAt: string | null } }>(authGet, "/api/auth/me", { session: token, params: { action: "me" } });
    expect(me.data!.user.emailVerifiedAt).toBeTruthy();
    // The link from the same email is consumed too.
    const again = await call(authPost, "/api/auth/verify-email", { body: { token: link }, params: { action: "verify-email" } });
    expect(again.status).toBe(400);
  });

  it("signs up, requires email verification, verifies via emailed link, creates an organization", async () => {
    const email = `${uniq("signup")}@example.com`;
    const res = await call(authPost, "/api/auth/signup", { body: { email, password: "CorrectHorse42!", firstName: "Ava", lastName: "Owner", acceptTerms: true }, params: { action: "signup" } });
    expect(res.status).toBe(200);
    const token = cookieValue(res.headers, SESSION);
    expect(token).toBeTruthy();
    expect(res.headers.getSetCookie().join(";")).toMatch(/HttpOnly/i);

    // Unverified users cannot use tenant endpoints.
    const blocked = await call(orgsPost, "/api/v1/organizations", { session: token, body: { name: "Ava HVAC", industry: "HVAC" } });
    expect(blocked.status).toBe(403);
    expect((blocked.error?.details as { reason: string }).reason).toBe("EMAIL_NOT_VERIFIED");

    // Verification link was emailed.
    const mail = ConsoleEmailProvider.sent.find((m) => m.to === email && /verification code/i.test(m.subject));
    const link = mail!.text.match(/token=([A-Za-z0-9_-]+)/)![1];
    const verify = await call(authPost, "/api/auth/verify-email", { body: { token: link }, params: { action: "verify-email" } });
    expect(verify.status).toBe(200);
    // Token is single-use.
    const again = await call(authPost, "/api/auth/verify-email", { body: { token: link }, params: { action: "verify-email" } });
    expect(again.status).toBe(400);

    const created = await call<{ id: string }>(orgsPost, "/api/v1/organizations", { session: token, body: { name: "Ava HVAC", industry: "HVAC" } });
    expect(created.status).toBe(200);
    const me = await call<{ organization: { id: string }; role: string }>(authGet, "/api/auth/me", { session: token, params: { action: "me" } });
    expect(me.data.organization.id).toBe(created.data.id);
    expect(me.data.role).toBe("OWNER");
    const list = await call<unknown[]>(orgsGet, "/api/v1/organizations", { session: token });
    expect(list.data).toHaveLength(1);
  });

  it("rejects wrong passwords generically, locks after 5 failures, and unlocks via reset", async () => {
    _resetRateLimitStore();
    const { user, password } = await createUser();
    for (let i = 0; i < 5; i++) {
      const r = await call(authPost, "/api/auth/login", { body: { email: user.email, password: "wrong-password-1" }, params: { action: "login" } });
      expect(r.status).toBe(401);
      expect(r.error?.message).toBe("Incorrect email or password.");
    }
    const locked = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    expect(locked.status).toBe(429);
    expect(locked.error?.message).toMatch(/locked|Too many/);
    // Unknown emails get the same generic error.
    _resetRateLimitStore();
    const ghost = await call(authPost, "/api/auth/login", { body: { email: "nobody@example.com", password: "whatever12345" }, params: { action: "login" } });
    expect(ghost.status).toBe(401);
    expect(ghost.error?.message).toBe("Incorrect email or password.");
    // Password reset clears the lock and revokes sessions.
    await call(authPost, "/api/auth/forgot-password", { body: { email: user.email }, params: { action: "forgot-password" } });
    const mail = ConsoleEmailProvider.sent.reverse().find((m) => m.to === user.email && /reset/i.test(m.subject));
    const tok = mail!.text.match(/token=([A-Za-z0-9_-]+)/)![1];
    const reset = await call(authPost, "/api/auth/reset-password", { body: { token: tok, password: "BrandNewPass99" }, params: { action: "reset-password" } });
    expect(reset.status).toBe(200);
    _resetRateLimitStore();
    const ok = await call(authPost, "/api/auth/login", { body: { email: user.email, password: "BrandNewPass99" }, params: { action: "login" } });
    expect(ok.status).toBe(200);
  });

  it("rejects mutating requests without CSRF token or with a foreign origin (including login)", async () => {
    const { user, password } = await createUser();
    const noCsrf = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" }, csrf: false });
    expect(noCsrf.status).toBe(403);
    const badOrigin = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" }, origin: "https://evil.example" });
    expect(badOrigin.status).toBe(403);
    const good = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    expect(good.status).toBe(200);
  });

  it("expired and revoked sessions are rejected; logout-all keeps only the current session", async () => {
    const { user, password } = await createUser();
    const a = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    const b = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    const ta = cookieValue(a.headers, SESSION)!;
    const tb = cookieValue(b.headers, SESSION)!;
    expect(ta).not.toBe(tb); // new session per login: no fixation
    const db = await getDb();
    // Expire A directly.
    await db.update(schema.sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.sessions.tokenHash, sha256(ta)));
    const meA = await call(authGet, "/api/auth/me", { session: ta, params: { action: "me" } });
    expect(meA.status).toBe(401);
    const meB = await call(authGet, "/api/auth/me", { session: tb, params: { action: "me" } });
    expect(meB.status).toBe(200);
    // Garbage token.
    const junk = await call(authGet, "/api/auth/me", { session: "x".repeat(43), params: { action: "me" } });
    expect(junk.status).toBe(401);
    // logout-all from B revokes everything except B.
    const c = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    const tc = cookieValue(c.headers, SESSION)!;
    const out = await call(authPost, "/api/auth/logout-all", { session: tb, params: { action: "logout-all" } });
    expect(out.status).toBe(200);
    expect((await call(authGet, "/api/auth/me", { session: tc, params: { action: "me" } })).status).toBe(401);
    expect((await call(authGet, "/api/auth/me", { session: tb, params: { action: "me" } })).status).toBe(200);
    // Explicit logout clears cookie and revokes.
    const lo = await call(authPost, "/api/auth/logout", { session: tb, params: { action: "logout" } });
    expect(lo.headers.getSetCookie().some((c) => c.startsWith(`${SESSION}=;`) || /Max-Age=0/.test(c))).toBe(true);
    expect((await call(authGet, "/api/auth/me", { session: tb, params: { action: "me" } })).status).toBe(401);
  });

  it("enforces MFA at login once enrolled and accepts recovery codes once", async () => {
    const { user, password } = await createUser();
    const login = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    const token = cookieValue(login.headers, SESSION)!;
    const enroll = await call<{ secret: string; otpauthUrl: string }>(authPost, "/api/auth/mfa-enroll", { session: token, params: { action: "mfa-enroll" } });
    expect(enroll.status).toBe(200);
    expect(enroll.data.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const bad = await call(authPost, "/api/auth/mfa-confirm", { session: token, body: { code: "000000" }, params: { action: "mfa-confirm" } });
    expect(bad.status).toBe(400);
    const confirm = await call<{ recoveryCodes: string[] }>(authPost, "/api/auth/mfa-confirm", { session: token, body: { code: currentTotp(enroll.data.secret) }, params: { action: "mfa-confirm" } });
    expect(confirm.status).toBe(200);
    expect(confirm.data.recoveryCodes).toHaveLength(10);

    _resetRateLimitStore();
    const step1 = await call<{ mfaRequired: boolean; mfaToken: string }>(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    expect(step1.data.mfaRequired).toBe(true);
    expect(cookieValue(step1.headers, SESSION)).toBeNull(); // no session before the second factor
    const wrong = await call(authPost, "/api/auth/mfa", { body: { mfaToken: step1.data.mfaToken, code: "123456" }, params: { action: "mfa" } });
    expect(wrong.status).toBe(401);
    const step2 = await call(authPost, "/api/auth/mfa", { body: { mfaToken: step1.data.mfaToken, code: currentTotp(enroll.data.secret) }, params: { action: "mfa" } });
    expect(step2.status).toBe(200);
    expect(cookieValue(step2.headers, SESSION)).toBeTruthy();
    // mfa token is single use
    const replay = await call(authPost, "/api/auth/mfa", { body: { mfaToken: step1.data.mfaToken, code: currentTotp(enroll.data.secret) }, params: { action: "mfa" } });
    expect(replay.status).toBe(401);
    // Recovery code path
    const step1b = await call<{ mfaToken: string }>(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    const rc = confirm.data.recoveryCodes[0];
    const viaRecovery = await call(authPost, "/api/auth/mfa", { body: { mfaToken: step1b.data.mfaToken, code: rc }, params: { action: "mfa" } });
    expect(viaRecovery.status).toBe(200);
    const step1c = await call<{ mfaToken: string }>(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    const reused = await call(authPost, "/api/auth/mfa", { body: { mfaToken: step1c.data.mfaToken, code: rc }, params: { action: "mfa" } });
    expect(reused.status).toBe(401);
  });

  it("never exposes password hashes through the API", async () => {
    const { user, password } = await createUser();
    const login = await call(authPost, "/api/auth/login", { body: { email: user.email, password }, params: { action: "login" } });
    const me = await call(authGet, "/api/auth/me", { session: cookieValue(login.headers, SESSION), params: { action: "me" } });
    expect(me.text).not.toContain("passwordHash");
    expect(me.text).not.toContain("$argon2");
  });

  it("rejects weak and common passwords at signup", async () => {
    const r1 = await call(authPost, "/api/auth/signup", { body: { email: `${uniq("w")}@example.com`, password: "password123", firstName: "A", lastName: "B", acceptTerms: true }, params: { action: "signup" } });
    expect(r1.status).toBe(422);
    const r2 = await call(authPost, "/api/auth/signup", { body: { email: `${uniq("w")}@example.com`, password: "short1", firstName: "A", lastName: "B", acceptTerms: true }, params: { action: "signup" } });
    expect(r2.status).toBe(422);
  });
});
