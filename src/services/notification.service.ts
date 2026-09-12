import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { enqueue } from "@/lib/jobs/queue";
import { logger } from "@/lib/observability/logger";
import { getMessagingProvider } from "@/lib/providers/messaging";
import { notificationEmail } from "@/lib/providers/email/templates";
import { sendEmail } from "@/lib/providers/email";
import { env } from "@/lib/env";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";
import type { Role } from "@/lib/rbac/permissions";

export type NotificationType = (typeof schema.notificationType.enumValues)[number];

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body: string;
  href?: string;
  /** Explicit recipients, or roles to fan out to. */
  userIds?: string[];
  roles?: Role[];
  /** Prevents duplicate fan-out for the same event. */
  dedupeKey?: string;
  /** Also send SMS/email according to each member's preferences (default true). */
  external?: boolean;
}

/**
 * Creates in-app notifications for the recipients and enqueues external delivery (SMS/email)
 * respecting each member's notification preferences. Safe to call inside request handlers.
 */
export async function notifyOrganization(organizationId: string, input: NotifyInput): Promise<number> {
  const db = await getDb();
  const members = await db
    .select({ userId: schema.memberships.userId, role: schema.memberships.role, notifySms: schema.memberships.notifySms, notifyEmail: schema.memberships.notifyEmail })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.memberships.userId, schema.users.id))
    .where(and(eq(schema.memberships.organizationId, organizationId), isNull(schema.users.deletedAt)));

  const recipients = members.filter((m) => (input.userIds ? input.userIds.includes(m.userId) : input.roles ? input.roles.includes(m.role) : true));
  if (!recipients.length) return 0;

  if (input.dedupeKey) {
    const existing = await db.query.jobs.findFirst({ where: eq(schema.jobs.idempotencyKey, `notify:${input.dedupeKey}`), columns: { id: true } });
    if (existing) return 0;
  }

  await db.insert(schema.notifications).values(
    recipients.map((r) => ({ organizationId, userId: r.userId, type: input.type, title: input.title, body: input.body, href: input.href ?? null })),
  );

  const { created } = await enqueue({
    type: "notification.deliver",
    organizationId,
    idempotencyKey: input.dedupeKey ? `notify:${input.dedupeKey}` : undefined,
    payload: { organizationId, title: input.title, body: input.body, href: input.href ?? null, type: input.type, recipients: recipients.map((r) => ({ userId: r.userId, sms: r.notifySms, email: r.notifyEmail })), external: input.external ?? true },
    maxAttempts: 3,
  });
  return created ? recipients.length : 0;
}

/** Worker: deliver SMS/email for a notification fan-out. */
export async function deliverNotification(payload: { organizationId: string; title: string; body: string; href: string | null; type: NotificationType; recipients: Array<{ userId: string; sms: boolean; email: boolean }>; external: boolean }) {
  if (!payload.external) return;
  const db = await getDb();
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, payload.organizationId) });
  if (!org) return;
  const users = await db.query.users.findMany({ where: inArray(schema.users.id, payload.recipients.map((r) => r.userId)), columns: { id: true, email: true, phone: true, notificationPreferences: true, firstName: true } });
  const fromNumber = await db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.organizationId, org.id), eq(schema.phoneNumbers.status, "ACTIVE"), eq(schema.phoneNumbers.smsEnabled, true)) });
  const provider = getMessagingProvider({ isDemo: org.isDemo });
  const link = payload.href ? `${env().APP_URL}${payload.href}` : undefined;

  for (const r of payload.recipients) {
    const u = users.find((x) => x.id === r.userId);
    if (!u) continue;
    if (r.email && u.notificationPreferences.email) {
      try {
        await sendEmail(notificationEmail(u.email, payload.title, payload.body, link));
      } catch (err) {
        logger.warn({ err, userId: u.id }, "notification email failed");
      }
    }
    // Team SMS alerts only when the org has an active number to send from and the user opted in.
    if (r.sms && u.notificationPreferences.sms && u.phone && fromNumber && !org.isDemo) {
      try {
        await provider.send({ to: u.phone, from: fromNumber.e164, body: `${org.name}: ${payload.title}. ${payload.body}${link ? ` ${link}` : ""}`.slice(0, 480) });
      } catch (err) {
        logger.warn({ err, userId: u.id }, "notification sms failed");
      }
    }
  }
}

export async function listNotifications(ctx: TenantContext, opts: { unreadOnly?: boolean; limit?: number } = {}) {
  const db = await getDb();
  return db.query.notifications.findMany({
    where: and(eq(schema.notifications.userId, ctx.userId), eq(schema.notifications.organizationId, ctx.organizationId), opts.unreadOnly ? isNull(schema.notifications.readAt) : undefined),
    orderBy: [desc(schema.notifications.createdAt)],
    limit: Math.min(100, opts.limit ?? 30),
  });
}

export async function unreadCount(ctx: TenantContext): Promise<number> {
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, ctx.userId), eq(schema.notifications.organizationId, ctx.organizationId), isNull(schema.notifications.readAt)));
  return n;
}

export async function markNotificationsRead(ctx: TenantContext, ids?: string[]) {
  const db = await getDb();
  await db
    .update(schema.notifications)
    .set({ readAt: new Date() })
    .where(and(eq(schema.notifications.userId, ctx.userId), eq(schema.notifications.organizationId, ctx.organizationId), isNull(schema.notifications.readAt), ids?.length ? inArray(schema.notifications.id, ids) : undefined));
}

export async function updateNotificationPreferences(ctx: TenantContext, prefs: { email: boolean; sms: boolean; inApp: boolean }) {
  requirePermission(ctx, "settings:read");
  const db = await getDb();
  await db.update(schema.users).set({ notificationPreferences: prefs, updatedAt: new Date() }).where(eq(schema.users.id, ctx.userId));
}
