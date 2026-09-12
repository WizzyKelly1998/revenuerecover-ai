import { NextRequest } from "next/server";
import { CSRF_COOKIE, CSRF_HEADER } from "@/lib/auth/csrf";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth/admin-session";

/**
 * Build a NextRequest the way a browser (or API client) would, so route handlers are exercised
 * end-to-end: cookies, CSRF header + origin, JSON body.
 */
export interface CallOptions {
  method?: string;
  body?: unknown;
  session?: string | null;
  adminSession?: string | null;
  apiKey?: string;
  csrf?: boolean;
  origin?: string | null;
  headers?: Record<string, string>;
  rawBody?: string;
  contentType?: string;
}

const CSRF = "test-csrf-token-0123456789abcdef0123456789abcdef";

export function makeRequest(path: string, opts: CallOptions = {}): NextRequest {
  const method = opts.method ?? (opts.body !== undefined || opts.rawBody !== undefined ? "POST" : "GET");
  const headers = new Headers(opts.headers);
  const cookies: string[] = [];
  if (opts.session) cookies.push(`${SESSION_COOKIE}=${opts.session}`);
  if (opts.adminSession) cookies.push(`${ADMIN_SESSION_COOKIE}=${opts.adminSession}`);
  const wantsCsrf = opts.csrf ?? true;
  if (wantsCsrf && method !== "GET") {
    cookies.push(`${CSRF_COOKIE}=${CSRF}`);
    headers.set(CSRF_HEADER, CSRF);
  }
  if (opts.origin !== null) headers.set("origin", opts.origin ?? "http://localhost:3000");
  if (cookies.length) headers.set("cookie", cookies.join("; "));
  if (opts.apiKey) headers.set("authorization", `Bearer ${opts.apiKey}`);
  let body: string | undefined;
  if (opts.rawBody !== undefined) {
    body = opts.rawBody;
    headers.set("content-type", opts.contentType ?? "application/x-www-form-urlencoded");
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers.set("content-type", "application/json");
  }
  headers.set("user-agent", "vitest");
  return new NextRequest(`http://localhost:3000${path}`, { method, headers, body });
}

export async function call<T = unknown>(handler: (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>, path: string, opts: CallOptions & { params?: Record<string, string> } = {}) {
  const req = makeRequest(path, opts);
  const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) });
  const text = await res.text();
  let json: { data?: T; error?: { code: string; message: string; details?: unknown } } = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    /* non-JSON body (TwiML etc.) */
  }
  return { status: res.status, json, text, headers: res.headers, data: json.data as T, error: json.error };
}

export function cookieValue(headers: Headers, name: string): string | null {
  const all = headers.getSetCookie?.() ?? [];
  for (const c of all) {
    const m = c.match(new RegExp(`^${name}=([^;]*)`));
    if (m) return m[1];
  }
  return null;
}
