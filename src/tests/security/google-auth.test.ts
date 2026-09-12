import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[action]/route";
import { GET as googleStart } from "@/app/api/auth/google/route";
import { GET as googleCallback } from "@/app/api/auth/google/callback/route";
import { createTransaction, GOOGLE_STATE_COOKIE, readTransaction } from "@/lib/auth/google";
import { resetEnvCache } from "@/lib/env";
import { _resetRateLimitStore } from "@/lib/rate-limit";
import * as auth from "@/services/auth.service";
import { call, makeRequest } from "../helpers/http";
import { createUser, uniq } from "../helpers/factories";

const meta = { ip: "203.0.113.9", userAgent: "vitest", requestId: "t" };

function withGoogleEnv() {
  process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
  resetEnvCache();
}

afterEach(() => {
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  resetEnvCache();
  vi.restoreAllMocks();
  _resetRateLimitStore();
});

describe("Google sign-in", () => {
  it("creates a verified account on first sign-in and reuses it afterwards", async () => {
    const email = `${uniq("google")}@example.com`;
    const profile = { sub: uniq("sub"), email, emailVerified: true, givenName: "Grace", familyName: "Hopper", picture: null };
    const first = await auth.loginWithGoogle(profile, meta);
    expect(first.kind).toBe("session");
    if (first.kind !== "session") throw new Error("unreachable");

    // Email is already verified, so tenant endpoints work immediately (no verification gate).
    const me = await call<{ user: { emailVerifiedAt: string | null; firstName: string }; auth: { hasPassword: boolean; providers: Array<{ provider: string }> } }>(authGet, "/api/auth/me", { session: first.sessionToken, params: { action: "me" } });
    expect(me.status).toBe(200);
    expect(me.data!.user.emailVerifiedAt).toBeTruthy();
    expect(me.data!.user.firstName).toBe("Grace");
    expect(me.data!.auth.hasPassword).toBe(false);
    expect(me.data!.auth.providers.map((p) => p.provider)).toEqual(["google"]);

    // Second sign-in with the same Google subject maps to the same user; no duplicate accounts.
    const second = await auth.loginWithGoogle({ ...profile, email: `changed-${email}` }, meta);
    expect(second.kind === "session" && second.userId).toBe(first.userId);
    const db = await getDb();
    const users = await db.query.users.findMany({ where: eq(schema.users.email, email) });
    expect(users).toHaveLength(1);
  });

  it("links to an existing password account with the same verified email", async () => {
    const { user } = await createUser({ verified: false });
    const res = await auth.loginWithGoogle({ sub: uniq("sub"), email: user.email.toUpperCase(), emailVerified: true, givenName: "X", familyName: "Y", picture: null }, meta);
    expect(res.kind === "session" && res.userId).toBe(user.id);
    const db = await getDb();
    const fresh = await db.query.users.findFirst({ where: eq(schema.users.id, user.id) });
    expect(fresh!.emailVerifiedAt).toBeTruthy();
    const linked = await db.query.oauthAccounts.findMany({ where: eq(schema.oauthAccounts.userId, user.id) });
    expect(linked).toHaveLength(1);
  });

  it("refuses Google accounts whose email is not verified", async () => {
    await expect(auth.loginWithGoogle({ sub: uniq("sub"), email: `${uniq("unv")}@example.com`, emailVerified: false, givenName: "X", familyName: "Y", picture: null }, meta)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("password login for a Google-only account fails with the generic error", async () => {
    const email = `${uniq("gonly")}@example.com`;
    await auth.loginWithGoogle({ sub: uniq("sub"), email, emailVerified: true, givenName: "X", familyName: "Y", picture: null }, meta);
    const res = await call(authPost, "/api/auth/login", { body: { email, password: "AnythingAtAll123" }, params: { action: "login" } });
    expect(res.status).toBe(401);
    expect(res.error?.message).toBe("Incorrect email or password.");
  });

  it("a Google-only account can set a first password without a current one", async () => {
    const email = `${uniq("setpw")}@example.com`;
    const r = await auth.loginWithGoogle({ sub: uniq("sub"), email, emailVerified: true, givenName: "X", familyName: "Y", picture: null }, meta);
    if (r.kind !== "session") throw new Error("unreachable");
    const set = await call(authPost, "/api/auth/change-password", { session: r.sessionToken, body: { currentPassword: "-", newPassword: "BrandNewPass123" }, params: { action: "change-password" } });
    expect(set.status).toBe(200);
    const login = await call(authPost, "/api/auth/login", { body: { email, password: "BrandNewPass123" }, params: { action: "login" } });
    expect(login.status).toBe(200);
  });

  it("start route explains when Google is not configured", async () => {
    const res = await googleStart(makeRequest("/api/auth/google"));
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.headers.get("location")).toContain("/login?error=google_unavailable");
  });

  it("start route sets a signed PKCE transaction cookie and only allows same-origin next paths", async () => {
    withGoogleEnv();
    const res = await googleStart(makeRequest("/api/auth/google?next=https://evil.example/phish"));
    const location = res.headers.get("location")!;
    expect(location.startsWith("https://accounts.google.com/o/oauth2/v2/auth?")).toBe(true);
    expect(location).toContain("code_challenge_method=S256");
    expect(location).toContain("prompt=select_account");
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${GOOGLE_STATE_COOKIE}=`))!;
    expect(cookie).toMatch(/HttpOnly/i);
    const t = readTransaction(decodeURIComponent(cookie.split(";")[0].split("=")[1]));
    expect(t?.next).toBe("/app");
    expect(new URL(location).searchParams.get("state")).toBe(t!.state);
  });

  it("callback rejects a missing or mismatched state and a tampered cookie", async () => {
    withGoogleEnv();
    const noCookie = await googleCallback(makeRequest("/api/auth/google/callback?code=abc&state=xyz"));
    expect(noCookie.headers.get("location")).toContain("error=google_state");

    const { cookieValue } = createTransaction("/app");
    const wrongState = await googleCallback(makeRequest("/api/auth/google/callback?code=abc&state=not-the-state", { headers: { cookie: `${GOOGLE_STATE_COOKIE}=${cookieValue}` } }));
    expect(wrongState.headers.get("location")).toContain("error=google_state");

    const tampered = cookieValue.slice(0, -2) + "zz";
    expect(readTransaction(tampered)).toBeNull();
  });

  it("callback completes sign-in when Google returns a verified profile", async () => {
    withGoogleEnv();
    const email = `${uniq("cb")}@example.com`;
    const sub = uniq("sub");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "ya29.test" }), { headers: { "content-type": "application/json" } });
      if (url.startsWith("https://openidconnect.googleapis.com/v1/userinfo")) return new Response(JSON.stringify({ sub, email, email_verified: true, given_name: "Cal", family_name: "Back" }), { headers: { "content-type": "application/json" } });
      throw new Error(`unexpected fetch ${url}`);
    });
    const { transaction, cookieValue } = createTransaction("/app/leads");
    const res = await googleCallback(makeRequest(`/api/auth/google/callback?code=4/abc&state=${transaction.state}`, { headers: { cookie: `${GOOGLE_STATE_COOKIE}=${cookieValue}` } }));
    expect(res.headers.get("location")).toBe("http://localhost:3000/app/leads");
    const setCookies = res.headers.getSetCookie().join("\n");
    expect(setCookies).toMatch(/rr_session=/);
    expect(setCookies).toMatch(/rr_google_oauth=;/);
    const db = await getDb();
    const user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
    expect(user?.emailVerifiedAt).toBeTruthy();
  });
});
