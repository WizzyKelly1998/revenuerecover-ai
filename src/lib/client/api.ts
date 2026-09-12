"use client";

/**
 * Browser-side API client. Handles the CSRF double-submit cookie automatically and normalises
 * errors into `ApiError` so UI code can show `error.message` directly.
 */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
  get fieldErrors(): Record<string, string[]> {
    return this.details && typeof this.details === "object" && !("reason" in (this.details as object)) ? (this.details as Record<string, string[]>) : {};
  }
}

const CSRF_COOKIE = "rr_csrf";
const CSRF_HEADER = "x-csrf-token";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

let csrfPromise: Promise<string> | null = null;
async function csrfToken(): Promise<string> {
  const existing = readCookie(CSRF_COOKIE);
  if (existing) return existing;
  if (!csrfPromise) {
    csrfPromise = fetch("/api/auth/csrf", { credentials: "same-origin" })
      .then(async (r) => {
        const j = await r.json();
        return readCookie(CSRF_COOKIE) ?? (j?.data?.token as string);
      })
      .finally(() => {
        csrfPromise = null;
      });
  }
  return csrfPromise;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.formData ? "POST" : "GET");
  const headers: Record<string, string> = { accept: "application/json" };
  if (method !== "GET") headers[CSRF_HEADER] = await csrfToken();
  let body: BodyInit | undefined;
  if (opts.formData) body = opts.formData;
  else if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, { method, headers, body, credentials: "same-origin", signal: opts.signal });
  const text = await res.text();
  let json: { data?: T; error?: { code: string; message: string; details?: unknown } } = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    if (!res.ok) throw new ApiError("INTERNAL", `Request failed (${res.status})`, res.status);
  }
  if (!res.ok || json.error) {
    const e = json.error ?? { code: "INTERNAL", message: `Request failed (${res.status})` };
    throw new ApiError(e.code, e.message, res.status, e.details);
  }
  return json.data as T;
}

export const apiGet = <T,>(path: string, signal?: AbortSignal) => api<T>(path, { signal });
export const apiPost = <T,>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: body ?? {} });
export const apiPatch = <T,>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body });
export const apiDelete = <T,>(path: string) => api<T>(path, { method: "DELETE" });
