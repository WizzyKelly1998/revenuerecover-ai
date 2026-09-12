import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/api/handler";
import { ensureCsrfCookie } from "@/lib/auth/csrf";
import { fetchGoogleProfile, GOOGLE_STATE_COOKIE, googleConfigured, readTransaction } from "@/lib/auth/google";
import { setSessionCookie } from "@/lib/auth/session";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { captureException } from "@/lib/observability/errors";
import { logger } from "@/lib/observability/logger";
import * as auth from "@/services/auth.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/google/callback?code=…&state=… — Google redirects here.
 * Verifies the state against the signed cookie, exchanges the code (PKCE), fetches the verified
 * profile and creates a session. Every failure lands on /login with a short error code; details
 * stay in the server log.
 */
export async function GET(req: NextRequest) {
  const base = env().APP_URL;
  const fail = (code: string) => {
    const res = NextResponse.redirect(`${base}/login?error=${code}`);
    res.cookies.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });
    return res;
  };
  if (!googleConfigured()) return fail("google_unavailable");

  const transaction = readTransaction(req.cookies.get(GOOGLE_STATE_COOKIE)?.value);
  const state = req.nextUrl.searchParams.get("state") ?? "";
  const code = req.nextUrl.searchParams.get("code");
  if (req.nextUrl.searchParams.get("error")) return fail("google_denied");
  if (!transaction || !state || !safeEqual(transaction.state, state)) return fail("google_state");
  if (!code) return fail("google_denied");

  const requestId = randomUUID();
  try {
    const profile = await fetchGoogleProfile(code, transaction.codeVerifier);
    const result = await auth.loginWithGoogle(profile, { ip: clientIp(req), userAgent: req.headers.get("user-agent"), requestId });

    if (result.kind === "mfa_required") {
      // The token rides in the URL fragment: never sent to the server or leaked via Referer.
      const res = NextResponse.redirect(`${base}/login#mfa=${encodeURIComponent(result.mfaToken)}`);
      res.cookies.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });
      return res;
    }
    const res = NextResponse.redirect(`${base}${transaction.next}`);
    setSessionCookie(res, result.sessionToken);
    ensureCsrfCookie(req, res);
    res.cookies.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });
    return res;
  } catch (err) {
    if (err instanceof AppError) {
      logger.warn({ requestId, code: err.code, message: err.message }, "google sign-in refused");
      return fail(err.code === "RATE_LIMITED" ? "rate_limited" : "google_refused");
    }
    captureException(err, { requestId, where: "google-callback" });
    return fail("google_failed");
  }
}
