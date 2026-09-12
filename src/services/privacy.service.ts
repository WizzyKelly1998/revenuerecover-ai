import { and, eq, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { logger } from "@/lib/observability/logger";

/**
 * Data retention + hard purge. Runs daily from the worker.
 * - Conversations/messages older than each org's retention window are deleted.
 * - Organizations soft-deleted more than 30 days ago are hard-deleted (cascades).
 * - Users with no memberships and soft-deleted >30 days are hard-deleted.
 */
export async function runRetentionPurge(): Promise<{ messagesDeleted: number; conversationsDeleted: number; orgsPurged: number; usersPurged: number }> {
  const db = await getDb();
  let messagesDeleted = 0;
  let conversationsDeleted = 0;

  const orgs = await db.query.organizations.findMany({ columns: { id: true, dataRetentionDays: true } });
  for (const org of orgs) {
    const cutoff = new Date(Date.now() - org.dataRetentionDays * 86_400_000);
    const m = await db.delete(schema.messages).where(and(eq(schema.messages.organizationId, org.id), lt(schema.messages.createdAt, cutoff))).returning({ id: schema.messages.id });
    messagesDeleted += m.length;
    const c = await db
      .delete(schema.conversations)
      .where(and(eq(schema.conversations.organizationId, org.id), inArray(schema.conversations.status, ["RESOLVED", "CLOSED"]), lt(sql`coalesce(${schema.conversations.lastMessageAt}, ${schema.conversations.createdAt})`, cutoff)))
      .returning({ id: schema.conversations.id });
    conversationsDeleted += c.length;
  }

  const purgeBefore = new Date(Date.now() - 30 * 86_400_000);
  const orgsPurged = (await db.delete(schema.organizations).where(and(isNotNull(schema.organizations.deletedAt), lte(schema.organizations.deletedAt, purgeBefore))).returning({ id: schema.organizations.id })).length;
  const usersPurged = (await db.delete(schema.users).where(and(isNotNull(schema.users.deletedAt), lte(schema.users.deletedAt, purgeBefore))).returning({ id: schema.users.id })).length;
  return { messagesDeleted, conversationsDeleted, orgsPurged, usersPurged };
}

/** Hourly housekeeping: expired tokens, old completed jobs, old metrics, old login attempts. */
export async function runMaintenance(): Promise<Record<string, number>> {
  const db = await getDb();
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
  const out: Record<string, number> = {};
  out.tokens = (await db.delete(schema.oneTimeTokens).where(lt(schema.oneTimeTokens.expiresAt, dayAgo)).returning({ id: schema.oneTimeTokens.id })).length;
  out.sessions = (await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, weekAgo)).returning({ id: schema.sessions.id })).length;
  out.jobs = (await db.delete(schema.jobs).where(and(eq(schema.jobs.status, "COMPLETED"), lt(schema.jobs.completedAt, weekAgo))).returning({ id: schema.jobs.id })).length;
  out.metrics = (await db.delete(schema.requestMetrics).where(lt(schema.requestMetrics.createdAt, weekAgo)).returning({ id: schema.requestMetrics.id })).length;
  out.loginAttempts = (await db.delete(schema.loginAttempts).where(lt(schema.loginAttempts.createdAt, monthAgo)).returning({ id: schema.loginAttempts.id })).length;
  out.webhookEvents = (await db.delete(schema.webhookEvents).where(and(eq(schema.webhookEvents.status, "PROCESSED"), lt(schema.webhookEvents.receivedAt, monthAgo))).returning({ id: schema.webhookEvents.id })).length;
  logger.debug(out, "maintenance done");
  return out;
}

/** Soft-delete a user account (owner-initiated). Organizations they solely own must be deleted first. */
export async function deleteUserAccount(userId: string): Promise<void> {
  const db = await getDb();
  const owned = await db
    .select({ organizationId: schema.memberships.organizationId })
    .from(schema.memberships)
    .where(and(eq(schema.memberships.userId, userId), eq(schema.memberships.role, "OWNER")));
  for (const o of owned) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.memberships).where(and(eq(schema.memberships.organizationId, o.organizationId), eq(schema.memberships.role, "OWNER")));
    if (n <= 1) {
      const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, o.organizationId), columns: { deletedAt: true } });
      if (!org?.deletedAt) throw new Error("You are the only owner of a business. Delete the business or transfer ownership first.");
    }
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.delete(schema.memberships).where(eq(schema.memberships.userId, userId));
    await tx.update(schema.sessions).set({ revokedAt: now }).where(eq(schema.sessions.userId, userId));
    await tx
      .update(schema.users)
      .set({ deletedAt: now, email: sql`${schema.users.email} || '.deleted.' || ${userId}`, firstName: "Deleted", lastName: "User", phone: null, mfaEnabled: false, updatedAt: now })
      .where(eq(schema.users.id, userId));
    await tx.delete(schema.mfaSecrets).where(eq(schema.mfaSecrets.userId, userId));
  });
}
