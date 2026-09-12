import { and, eq, gt, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { getDb, schema } from "@/db/client";
import { fingerprint, randomToken, sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";

/**
 * Platform-admin sessions. Separate table, separate cookie, separate login. Customer sessions are
 * never accepted for admin routes and vice versa.
 */
export const ADMIN_SESSION_COOKIE = "rr_admin_session";
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours, no sliding refresh

export type AdminRole = (typeof schema.adminRole.enumValues)[number];

export interface AdminContext {
  adminId: string;
  email: string;
  name: string;
  role: AdminRole;
  sessionId: string;
  ipAddress: string | null;
  mfaVerified: boolean;
}

export async function createAdminSession(opts: { adminUserId: string; ipAddress: string | null; userAgent: string | null; mfaVerified: boolean }) {
  const db = await getDb();
  const token = randomToken(32);
  const [row] = await db
    .insert(schema.adminSessions)
    .values({ adminUserId: opts.adminUserId, tokenHash: sha256(token), ipAddress: opts.ipAddress, userAgentHash: fingerprint(opts.userAgent), mfaVerifiedAt: opts.mfaVerified ? new Date() : null, expiresAt: new Date(Date.now() + ADMIN_TTL_MS) })
    .returning({ id: schema.adminSessions.id });
  return { token, sessionId: row.id };
}

export async function resolveAdminSession(token: string | undefined | null, ip: string | null): Promise<AdminContext | null> {
  if (!token || token.length < 20) return null;
  const db = await getDb();
  const s = await db.query.adminSessions.findFirst({ where: and(eq(schema.adminSessions.tokenHash, sha256(token)), isNull(schema.adminSessions.revokedAt), gt(schema.adminSessions.expiresAt, new Date())) });
  if (!s) return null;
  const a = await db.query.adminUsers.findFirst({ where: and(eq(schema.adminUsers.id, s.adminUserId), eq(schema.adminUsers.active, true)) });
  if (!a) return null;
  return { adminId: a.id, email: a.email, name: a.name, role: a.role, sessionId: s.id, ipAddress: ip, mfaVerified: Boolean(s.mfaVerifiedAt) };
}

export async function revokeAdminSession(token: string) {
  const db = await getDb();
  await db.update(schema.adminSessions).set({ revokedAt: new Date() }).where(eq(schema.adminSessions.tokenHash, sha256(token)));
}

export async function markAdminSessionMfa(sessionId: string) {
  const db = await getDb();
  await db.update(schema.adminSessions).set({ mfaVerifiedAt: new Date() }).where(eq(schema.adminSessions.id, sessionId));
}

export function setAdminCookie(res: NextResponse, token: string) {
  res.cookies.set(ADMIN_SESSION_COOKIE, token, { httpOnly: true, secure: env().APP_URL.startsWith("https://"), sameSite: "strict", path: "/", maxAge: ADMIN_TTL_MS / 1000 });
}

export function clearAdminCookie(res: NextResponse) {
  res.cookies.set(ADMIN_SESSION_COOKIE, "", { httpOnly: true, secure: env().APP_URL.startsWith("https://"), sameSite: "strict", path: "/", maxAge: 0 });
}

export async function getAdminFromCookies(ip: string | null = null): Promise<AdminContext | null> {
  const jar = await cookies();
  return resolveAdminSession(jar.get(ADMIN_SESSION_COOKIE)?.value, ip);
}

/** Optional CIDR/IP allow-list for the admin realm. */
export function adminIpAllowed(ip: string | null): boolean {
  const list = env().ADMIN_IP_ALLOWLIST?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!list?.length) return true;
  if (!ip) return false;
  return list.some((entry) => {
    if (!entry.includes("/")) return entry === ip;
    const [net, bitsStr] = entry.split("/");
    const bits = Number(bitsStr);
    const toInt = (x: string) => x.split(".").reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
    if (ip.includes(":") || net.includes(":")) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (toInt(ip) & mask) === (toInt(net) & mask);
  });
}

/** Server-component guard for /ops pages. */
export async function requireAdminPage(): Promise<AdminContext> {
  const { redirect } = await import("next/navigation");
  const admin = await getAdminFromCookies();
  if (!admin || !admin.mfaVerified) redirect("/ops/login");
  return admin!;
}
