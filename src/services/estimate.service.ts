import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { fireTrigger } from "@/lib/automation/engine";
import { formatPrice } from "@/lib/billing/plans";
import { badRequest, notFound } from "@/lib/errors";
import { requirePermission, systemContext, type TenantContext } from "@/lib/tenancy/context";
import { cancelPendingFollowUps, findOrCreateConversation, sendMessage } from "./conversation.service";
import { addActivity, setLeadStatus } from "./lead.service";

export type EstimateStatus = (typeof schema.estimateStatus.enumValues)[number];

export interface CreateEstimateInput {
  contactId: string;
  leadId?: string | null;
  title: string;
  description?: string;
  amountCents: number;
  lineItems?: Array<{ description: string; amountCents: number }>;
  expiresAt?: Date | null;
  followUpSchedule?: number[];
  sendNow?: boolean;
  /** When sending now: text the customer a summary. */
  sendSmsSummary?: boolean;
}

export async function createEstimate(ctx: TenantContext, input: CreateEstimateInput) {
  requirePermission(ctx, "estimates:write");
  const db = await getDb();
  const contact = await db.query.contacts.findFirst({ where: and(eq(schema.contacts.id, input.contactId), eq(schema.contacts.organizationId, ctx.organizationId)) });
  if (!contact) throw notFound("Contact not found");
  if (input.leadId) {
    const lead = await db.query.leads.findFirst({ where: and(eq(schema.leads.id, input.leadId), eq(schema.leads.organizationId, ctx.organizationId)), columns: { id: true } });
    if (!lead) throw notFound("Lead not found");
  }
  if (input.amountCents <= 0) throw badRequest("Amount must be greater than zero");
  const [estimate] = await db
    .insert(schema.estimates)
    .values({
      organizationId: ctx.organizationId,
      contactId: contact.id,
      leadId: input.leadId ?? null,
      createdByUserId: ctx.userId,
      title: input.title.trim(),
      description: input.description,
      amountCents: input.amountCents,
      lineItems: input.lineItems ?? [],
      expiresAt: input.expiresAt ?? null,
      followUpSchedule: input.followUpSchedule?.length ? input.followUpSchedule : [2, 5, 10, 21],
      status: "DRAFT",
    })
    .returning();
  if (input.leadId) await addActivity(db, ctx, input.leadId, "ESTIMATE", `Estimate drafted: ${estimate.title} (${formatPrice(estimate.amountCents)})`, { estimateId: estimate.id });
  if (input.sendNow) return sendEstimate(ctx, estimate.id, { sendSmsSummary: input.sendSmsSummary ?? true });
  return estimate;
}

/** Marks the estimate SENT, optionally texts a summary, and starts the follow-up sequence. */
export async function sendEstimate(ctx: TenantContext, estimateId: string, opts: { sendSmsSummary?: boolean } = {}) {
  requirePermission(ctx, "estimates:write");
  const db = await getDb();
  const est = await db.query.estimates.findFirst({ where: and(eq(schema.estimates.id, estimateId), eq(schema.estimates.organizationId, ctx.organizationId)) });
  if (!est) throw notFound("Estimate not found");
  if (est.status !== "DRAFT") throw badRequest("Only draft estimates can be sent");
  const now = new Date();
  const [updated] = await db.update(schema.estimates).set({ status: "SENT", sentAt: now, updatedAt: now }).where(eq(schema.estimates.id, est.id)).returning();
  if (est.leadId) {
    await addActivity(db, ctx, est.leadId, "ESTIMATE", `Estimate sent: ${est.title} (${formatPrice(est.amountCents)})`, { estimateId: est.id });
    await setLeadStatus(db, ctx, est.leadId, "ESTIMATE_SENT", { onlyFrom: ["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED"], extra: { estimatedValueCents: sql`coalesce(${schema.leads.estimatedValueCents}, ${est.amountCents})` } });
  }
  let conversationId: string | null = null;
  if (opts.sendSmsSummary) {
    const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, ctx.organizationId), columns: { name: true } });
    const phone = await db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.organizationId, ctx.organizationId), eq(schema.phoneNumbers.status, "ACTIVE")) });
    const { conversation } = await findOrCreateConversation(db, ctx, { contactId: est.contactId, leadId: est.leadId, phoneNumberId: phone?.id ?? null });
    conversationId = conversation.id;
    await sendMessage(ctx, {
      conversationId: conversation.id,
      body: `${org?.name ?? "We"} sent your estimate for ${est.title}: ${formatPrice(est.amountCents)}${est.expiresAt ? ` (valid until ${est.expiresAt.toLocaleDateString("en-US")})` : ""}. Reply here with any questions or to go ahead.`,
      sender: "SYSTEM",
      sourceKey: `estimate-sent:${est.id}`,
      automated: true,
    });
  }
  await fireTrigger(ctx, "ESTIMATE_SENT", { key: `estimate_sent:${est.id}`, leadId: est.leadId, estimateId: est.id, contactId: est.contactId, conversationId });
  return updated;
}

export async function updateEstimateStatus(ctx: TenantContext, estimateId: string, status: "ACCEPTED" | "DECLINED" | "VIEWED" | "EXPIRED", reason?: string) {
  requirePermission(ctx, "estimates:write");
  const db = await getDb();
  const est = await db.query.estimates.findFirst({ where: and(eq(schema.estimates.id, estimateId), eq(schema.estimates.organizationId, ctx.organizationId)) });
  if (!est) throw notFound("Estimate not found");
  const now = new Date();
  const patch: Partial<typeof schema.estimates.$inferInsert> = { status, updatedAt: now };
  if (status === "ACCEPTED") patch.acceptedAt = now;
  if (status === "DECLINED") {
    patch.declinedAt = now;
    patch.declineReason = reason ?? null;
  }
  if (status === "VIEWED") patch.viewedAt = est.viewedAt ?? now;
  const [updated] = await db.update(schema.estimates).set(patch).where(eq(schema.estimates.id, est.id)).returning();
  if (status === "ACCEPTED" || status === "DECLINED" || status === "EXPIRED") {
    await db.update(schema.scheduledFollowUps).set({ status: "CANCELLED", cancelledReason: `estimate ${status.toLowerCase()}` }).where(and(eq(schema.scheduledFollowUps.estimateId, est.id), eq(schema.scheduledFollowUps.status, "PENDING")));
  }
  if (est.leadId) {
    await addActivity(db, ctx, est.leadId, "ESTIMATE", `Estimate ${status.toLowerCase()}: ${est.title}${reason ? ` — ${reason}` : ""}`, { estimateId: est.id });
    if (status === "ACCEPTED") {
      await setLeadStatus(db, ctx, est.leadId, "WON", { extra: { recoveredValueCents: est.amountCents, estimatedValueCents: sql`coalesce(${schema.leads.estimatedValueCents}, ${est.amountCents})` } });
    } else if (status === "DECLINED") {
      await setLeadStatus(db, ctx, est.leadId, "LOST", { onlyFrom: ["ESTIMATE_SENT"], extra: { lostReason: reason ?? "Estimate declined" } });
    }
  }
  return updated;
}

export async function listEstimates(ctx: TenantContext, q: { status?: EstimateStatus; page?: number; pageSize?: number } = {}) {
  requirePermission(ctx, "estimates:read");
  const db = await getDb();
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(100, q.pageSize ?? 30);
  const where = and(eq(schema.estimates.organizationId, ctx.organizationId), q.status ? eq(schema.estimates.status, q.status) : undefined);
  const [items, [{ total }]] = await Promise.all([
    db
      .select({
        id: schema.estimates.id,
        title: schema.estimates.title,
        status: schema.estimates.status,
        amountCents: schema.estimates.amountCents,
        sentAt: schema.estimates.sentAt,
        expiresAt: schema.estimates.expiresAt,
        followUpsSent: schema.estimates.followUpsSent,
        followUpSchedule: schema.estimates.followUpSchedule,
        lastFollowUpAt: schema.estimates.lastFollowUpAt,
        leadId: schema.estimates.leadId,
        createdAt: schema.estimates.createdAt,
        contact: { id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, phoneE164: schema.contacts.phoneE164 },
      })
      .from(schema.estimates)
      .innerJoin(schema.contacts, eq(schema.estimates.contactId, schema.contacts.id))
      .where(where)
      .orderBy(desc(schema.estimates.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.estimates).where(where),
  ]);
  return { items, page, pageSize, total };
}

export async function getEstimate(ctx: TenantContext, estimateId: string) {
  requirePermission(ctx, "estimates:read");
  const db = await getDb();
  const est = await db.query.estimates.findFirst({ where: and(eq(schema.estimates.id, estimateId), eq(schema.estimates.organizationId, ctx.organizationId)) });
  if (!est) throw notFound("Estimate not found");
  const [contact, followUps] = await Promise.all([
    db.query.contacts.findFirst({ where: eq(schema.contacts.id, est.contactId) }),
    db.query.scheduledFollowUps.findMany({ where: eq(schema.scheduledFollowUps.estimateId, est.id), orderBy: [asc(schema.scheduledFollowUps.runAt)] }),
  ]);
  return { estimate: est, contact: contact!, followUps };
}

/** Scheduler: expire estimates past their expiry date. */
export async function expireEstimates(): Promise<number> {
  const db = await getDb();
  const rows = await db
    .update(schema.estimates)
    .set({ status: "EXPIRED", updatedAt: new Date() })
    .where(and(inArray(schema.estimates.status, ["SENT", "VIEWED"]), lte(schema.estimates.expiresAt, new Date())))
    .returning({ id: schema.estimates.id, organizationId: schema.estimates.organizationId, leadId: schema.estimates.leadId, contactId: schema.estimates.contactId });
  for (const r of rows) {
    await db.update(schema.scheduledFollowUps).set({ status: "CANCELLED", cancelledReason: "estimate expired" }).where(and(eq(schema.scheduledFollowUps.estimateId, r.id), eq(schema.scheduledFollowUps.status, "PENDING")));
    const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, r.organizationId), columns: { isDemo: true } });
    await fireTrigger(systemContext(r.organizationId, org?.isDemo ?? false), "ESTIMATE_NOT_ACCEPTED", { key: `estimate_expired:${r.id}`, leadId: r.leadId, estimateId: r.id, contactId: r.contactId });
  }
  return rows.length;
}

export { cancelPendingFollowUps };
