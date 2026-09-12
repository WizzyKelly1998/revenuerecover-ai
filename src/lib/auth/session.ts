import { and, eq, gt, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { getDb, schema } from "@/db/client";
import { fingerprint, randomToken, sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";
import type { Role } from "@/lib/rbac/permissions";

export const SESSION_COOKIE = "rr_session";
const IDLE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days sliding
const ABSOLUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days hard cap
const REFRESH_AFTER_MS = 60 * 60 * 1000; // extend idle expiry at most hourly (write amplification)

export interface ResolvedSession {
  session: typeof schema.sessions.$inferSelect;
  user: Omit<typeof schema.users.$inferSelect, "passwordHash">;
  membership: typeof schema.memberships.$inferSelect | null;
  organization: typeof schema.organizations.$inferSelect | null;
  role: Role | null;
}

export async function createSession(opts: {
  userId: string;
  activeOrganizationId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  mfaVerified: boolean;
}): Promise<{ token: string; sessionId: string }> {
  const db = await getDb();
  const token = randomToken(32);
  const now = Date.now();
  const [row] = await db
    .insert(schema.sessions)
    .values({
      userId: opts.userId,
      tokenHash: sha256(token),
      activeOrganizationId: opts.activeOrganizationId,
      ipAddress: opts.ipAddress,
      userAgentHash: fingerprint(opts.userAgent),
      mfaVerifiedAt: opts.mfaVerified ? new Date(now) : null,
      expiresAt: new Date(now + IDLE_TTL_MS),
      absoluteExpiresAt: new Date(now + ABSOLUTE_TTL_MS),
    })
    .returning({ id: schema.sessions.id });
  return { token, sessionId: row.id };
}

/** Resolve a raw cookie token into user + active org membership. Returns null for anything invalid. */
export async function resolveSession(token: string | undefined | null): Promise<ResolvedSession | null> {
  if (!token || token.length < 20) return null;
  const db = await getDb();
  const now = new Date();
  const tokenHash = sha256(token);

  const session = await db.query.sessions.findFirst({
    where: and(eq(schema.sessions.tokenHash, tokenHash), isNull(schema.sessions.revokedAt), gt(schema.sessions.expiresAt, now)),
  });
  if (!session) return null;
  if (session.absoluteExpiresAt <= now) {
    await db.update(schema.sessions).set({ revokedAt: now }).where(eq(schema.sessions.id, session.id));
    return null;
  }

  const user = await db.query.users.findFirst({
    where: and(eq(schema.users.id, session.userId), isNull(schema.users.deletedAt)),
    columns: { passwordHash: false },
  });
  if (!user) return null;

  // Password change after session creation invalidates the session.
  if (user.passwordChangedAt && user.passwordChangedAt > session.createdAt) {
    await db.update(schema.sessions).set({ revokedAt: now }).where(eq(schema.sessions.id, session.id));
    return null;
  }

  let membership: ResolvedSession["membership"] = null;
  let organization: ResolvedSession["organization"] = null;
  if (session.activeOrganizationId) {
    membership =
      (await db.query.memberships.findFirst({
        where: and(eq(schema.memberships.userId, user.id), eq(schema.memberships.organizationId, session.activeOrganizationId)),
      })) ?? null;
    if (membership) {
      organization =
        (await db.query.organizations.findFirst({
          where: and(eq(schema.organizations.id, membership.organizationId), isNull(schema.organizations.deletedAt)),
        })) ?? null;
      if (!organization) membership = null;
    }
  }

  // Sliding expiration, throttled.
  if (now.getTime() - session.lastSeenAt.getTime() > REFRESH_AFTER_MS) {
    const newExpiry = new Date(Math.min(now.getTime() + IDLE_TTL_MS, session.absoluteExpiresAt.getTime()));
    await db.update(schema.sessions).set({ lastSeenAt: now, expiresAt: newExpiry }).where(eq(schema.sessions.id, session.id));
  }

  return { session, user, membership, organization, role: membership?.role ?? null };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  const db = await getDb();
  await db.update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.tokenHash, sha256(token)));
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<number> {
  const db = await getDb();
  const rows = await db
    .update(schema.sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt)))
    .returning({ id: schema.sessions.id });
  if (exceptSessionId) {
    await db.update(schema.sessions).set({ revokedAt: null }).where(eq(schema.sessions.id, exceptSessionId));
    return rows.filter((r) => r.id !== exceptSessionId).length;
  }
  return rows.length;
}

export async function switchActiveOrganization(sessionId: string, organizationId: string): Promise<void> {
  const db = await getDb();
  await db.update(schema.sessions).set({ activeOrganizationId: organizationId }).where(eq(schema.sessions.id, sessionId));
}

export async function markSessionMfaVerified(sessionId: string): Promise<void> {
  const db = await getDb();
  await db.update(schema.sessions).set({ mfaVerifiedAt: new Date() }).where(eq(schema.sessions.id, sessionId));
}

// ---- cookie helpers ---------------------------------------------------------------------------

export function sessionCookieOptions() {
  const secure = env().APP_URL.startsWith("https://");
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: Math.floor(ABSOLUTE_TTL_MS / 1000),
  };
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
}

/** For server components / layouts. */
export async function getSessionFromCookies(): Promise<ResolvedSession | null> {
  const jar = await cookies();
  return resolveSession(jar.get(SESSION_COOKIE)?.value);
}
