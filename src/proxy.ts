import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge-of-app proxy (Next.js 16 name for middleware). Responsibilities:
 *   1. Security headers on every response (CSP with per-request nonce, HSTS, frame denial...).
 *   2. Cheap redirect for unauthenticated dashboard/admin navigations (cookie presence only —
 *      real authorization happens in layouts and API handlers; this is UX, not security).
 *
 * No database access here by design.
 */
const SESSION_COOKIE = "rr_session";
const ADMIN_COOKIE = "rr_admin_session";

function buildCsp(nonce: string, isDev: boolean): string {
  const scriptSrc = isDev ? `'self' 'unsafe-eval' 'unsafe-inline'` : `'self' 'nonce-${nonce}' 'strict-dynamic'`;
  return [
    `default-src 'self'`,
    `script-src ${scriptSrc}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob: https:`,
    `font-src 'self' data:`,
    `connect-src 'self' https://api.stripe.com${isDev ? " ws: wss:" : ""}`,
    `frame-src https://checkout.stripe.com https://billing.stripe.com`,
    `worker-src 'self' blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    `upgrade-insecure-requests`,
  ].join("; ");
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isDev = process.env.NODE_ENV !== "production";
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");

  // Optimistic redirects for page navigations only (never for API routes).
  if (pathname.startsWith("/app") && !req.cookies.get(SESSION_COOKIE)) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  if (pathname.startsWith("/ops") && pathname !== "/ops/login" && pathname !== "/ops/accept-invite" && !req.cookies.get(ADMIN_COOKIE)) {
    const url = req.nextUrl.clone();
    url.pathname = "/ops/login";
    return NextResponse.redirect(url);
  }

  const csp = buildCsp(nonce, isDev);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  // Next.js reads the CSP from the *request* headers to stamp the nonce onto every script tag it
  // emits (framework chunks + inline RSC payload). Without this the strict policy blocks the app.
  requestHeaders.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(self), usb=()");
  res.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  res.headers.set("X-DNS-Prefetch-Control", "off");
  if (!isDev) res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  if (pathname.startsWith("/api/") || pathname.startsWith("/app") || pathname.startsWith("/ops")) res.headers.set("Cache-Control", "no-store");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)"],
};
