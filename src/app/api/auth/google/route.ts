import { NextResponse, type NextRequest } from "next/server";
import { buildAuthorizationUrl, createTransaction, GOOGLE_STATE_COOKIE, googleConfigured } from "@/lib/auth/google";
import { env } from "@/lib/env";
import { rateLimit, RULES } from "@/lib/rate-limit";
import { clientIp } from "@/lib/api/handler";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/google?next=/app — start Google sign-in.
 * Stores a signed state + PKCE verifier in a 10-minute HttpOnly cookie and redirects to Google.
 * No CSRF token is needed: this is a top-level navigation that creates no server state.
 */
export async function GET(req: NextRequest) {
  const base = env().APP_URL;
  if (!googleConfigured()) return NextResponse.redirect(`${base}/login?error=google_unavailable`);
  const rl = await rateLimit(`google-start:${clientIp(req) ?? "unknown"}`, RULES.loginIp);
  if (!rl.allowed) return NextResponse.redirect(`${base}/login?error=rate_limited`);

  const rawNext = req.nextUrl.searchParams.get("next") ?? "/app";
  // Only same-origin relative paths may be used as a post-login destination.
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/app";
  const { transaction, cookieValue } = createTransaction(next);
  const res = NextResponse.redirect(buildAuthorizationUrl(transaction));
  res.cookies.set(GOOGLE_STATE_COOKIE, cookieValue, {
    httpOnly: true,
    secure: base.startsWith("https://"),
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return res;
}
