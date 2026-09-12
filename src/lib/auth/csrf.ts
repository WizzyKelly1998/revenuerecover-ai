import type { NextRequest, NextResponse } from "next/server";
import { randomToken, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";

export const CSRF_COOKIE = "rr_csrf";
export const CSRF_HEADER = "x-csrf-token";

/**
 * Double-submit cookie + origin check. The cookie is readable by page JS (not HttpOnly) so the
 * client can mirror it into the request header; a cross-origin attacker cannot read it.
 */
export function ensureCsrfCookie(req: NextRequest, res: NextResponse): string {
  const existing = req.cookies.get(CSRF_COOKIE)?.value;
  if (existing && existing.length >= 32) return existing;
  const token = randomToken(24);
  res.cookies.set(CSRF_COOKIE, token, {
    httpOnly: false,
    secure: env().APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return token;
}

function originAllowed(req: NextRequest): boolean {
  const appOrigin = new URL(env().APP_URL).origin;
  const origin = req.headers.get("origin");
  if (origin) return origin === appOrigin;
  const referer = req.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin === appOrigin;
    } catch {
      return false;
    }
  }
  // Browsers always send Origin on cross-site POST. A request with neither header is a
  // non-browser client (which must use an API key, not cookies) and is rejected here.
  return false;
}

export function verifyCsrf(req: NextRequest): boolean {
  if (!originAllowed(req)) return false;
  const cookie = req.cookies.get(CSRF_COOKIE)?.value;
  const header = req.headers.get(CSRF_HEADER);
  if (!cookie || !header) return false;
  return safeEqual(cookie, header);
}
