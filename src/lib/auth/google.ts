import { createHash } from "node:crypto";
import { hmac, randomToken, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";

/**
 * Google sign-in (OpenID Connect, authorization-code flow with PKCE).
 *
 * We deliberately do not depend on an OAuth library: the flow is three HTTPS calls and the
 * security properties we care about are explicit here — a signed `state` bound to the browser
 * via cookie, a PKCE verifier so an intercepted code is useless, and the profile fetched from
 * Google's userinfo endpoint over TLS (so no JWT verification code path to get wrong).
 */
const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

export const GOOGLE_STATE_COOKIE = "rr_google_oauth";
const STATE_TTL_MS = 10 * 60 * 1000;

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  givenName: string;
  familyName: string;
  picture: string | null;
}

export function googleConfigured(): boolean {
  const e = env();
  return Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
}

export function googleRedirectUri(): string {
  return `${env().APP_URL}/api/auth/google/callback`;
}

/** Value stored in the short-lived HttpOnly cookie while the user is at Google. */
export interface OAuthTransaction {
  state: string;
  codeVerifier: string;
  next: string;
  issuedAt: number;
}

export function createTransaction(next: string): { transaction: OAuthTransaction; cookieValue: string } {
  const transaction: OAuthTransaction = { state: randomToken(24), codeVerifier: randomToken(48), next, issuedAt: Date.now() };
  const payload = Buffer.from(JSON.stringify(transaction)).toString("base64url");
  return { transaction, cookieValue: `${payload}.${hmac(payload)}` };
}

export function readTransaction(cookieValue: string | undefined): OAuthTransaction | null {
  if (!cookieValue) return null;
  const [payload, sig] = cookieValue.split(".");
  if (!payload || !sig || !safeEqual(hmac(payload), sig)) return null;
  try {
    const t = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as OAuthTransaction;
    if (typeof t.state !== "string" || typeof t.codeVerifier !== "string" || Date.now() - t.issuedAt > STATE_TTL_MS) return null;
    return t;
  } catch {
    return null;
  }
}

export function buildAuthorizationUrl(t: OAuthTransaction): string {
  const challenge = createHash("sha256").update(t.codeVerifier).digest("base64url");
  const params = new URLSearchParams({
    client_id: env().GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state: t.state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    // Ask Google to pick the account every time — a shared office computer must not silently
    // sign the previous person back in.
    prompt: "select_account",
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

/** Exchange the code, then fetch the verified profile. Throws on any provider error. */
export async function fetchGoogleProfile(code: string, codeVerifier: string): Promise<GoogleProfile> {
  const e = env();
  const tokenRes = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: e.GOOGLE_CLIENT_ID!,
      client_secret: e.GOOGLE_CLIENT_SECRET!,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenRes.ok) throw new Error(`Google token exchange failed (${tokenRes.status})`);
  const tokens = (await tokenRes.json()) as { access_token?: string };
  if (!tokens.access_token) throw new Error("Google token exchange returned no access token");

  const infoRes = await fetch(USERINFO_ENDPOINT, { headers: { authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(10_000) });
  if (!infoRes.ok) throw new Error(`Google userinfo failed (${infoRes.status})`);
  const info = (await infoRes.json()) as { sub?: string; email?: string; email_verified?: boolean; given_name?: string; family_name?: string; name?: string; picture?: string };
  if (!info.sub || !info.email) throw new Error("Google profile is missing sub/email");
  const [first = "", ...rest] = (info.name ?? "").split(" ");
  return {
    sub: info.sub,
    email: info.email,
    emailVerified: Boolean(info.email_verified),
    givenName: info.given_name || first || "New",
    familyName: info.family_name || rest.join(" ") || "User",
    picture: info.picture ?? null,
  };
}
