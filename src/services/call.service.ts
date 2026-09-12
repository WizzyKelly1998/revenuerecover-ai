import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { fireTrigger } from "@/lib/automation/engine";
import { enqueue } from "@/lib/jobs/queue";
import { logger } from "@/lib/observability/logger";
import type { CallStatusUpdate, InboundCallStart } from "@/lib/providers/messaging";
import { requirePermission, systemContext, type TenantContext } from "@/lib/tenancy/context";
import { incrementUsage } from "./billing.service";
import { findOrCreateConversation } from "./conversation.service";
import { addActivity, findOrCreateActiveLead, upsertContact } from "./lead.service";

/** Resolve the business number a call/SMS arrived on. Returns null for numbers we do not own. */
export async function resolveBusinessNumber(e164: string) {
  const db = await getDb();
  const number = await db.query.phoneNumbers.findFirst({ where: eq(schema.phoneNumbers.e164, e164) });
  if (!number) return null;
  const org = await db.query.organizations.findFirst({ where: and(eq(schema.organizations.id, number.organizationId), isNull(schema.organizations.deletedAt)) });
  if (!org) return null;
  return { number, org };
}

/** Inbound call started: record it as RINGING. The provider forwards to the owner's phone. */
export async function recordInboundCallStart(providerName: "twilio" | "simulated", start: InboundCallStart) {
  const resolved = await resolveBusinessNumber(start.to);
  if (!resolved) return null;
  const { number, org } = resolved;
  if (org.isDemo && providerName !== "simulated") return null;
  const db = await getDb();
  await db
    .insert(schema.calls)
    .values({ organizationId: org.id, phoneNumberId: number.id, direction: "INBOUND", status: "RINGING", fromE164: start.from, toE164: start.to, providerCallId: start.providerCallId })
    .onConflictDoNothing({ target: [schema.calls.organizationId, schema.calls.providerCallId] });
  return { number, org };
}

/**
 * Dial outcome arrived. For anything other than a real answer we create/update the lead and
 * enqueue the recovery job in the same transaction. The job is idempotent on the call id.
 */
export async function recordCallOutcome(providerName: "twilio" | "simulated", update: CallStatusUpdate): Promise<{ missed: boolean; callId?: string; leadId?: string }> {
  const resolved = await resolveBusinessNumber(update.to);
  if (!resolved) return { missed: false };
  const { number, org } = resolved;
  if (org.isDemo && providerName !== "simulated") return { missed: false };
  const ctx = systemContext(org.id, org.isDemo, `call:${update.providerCallId}`);
  const missed = update.outcome !== "ANSWERED";
  const now = new Date();

  const out = await (await getDb()).transaction(async (tx) => {
    const status = update.outcome === "ANSWERED" ? "ANSWERED" : update.outcome === "BUSY" ? "BUSY" : update.outcome === "FAILED" ? "FAILED" : update.outcome === "VOICEMAIL" ? "VOICEMAIL" : "MISSED";
    const existing = await tx.query.calls.findFirst({ where: and(eq(schema.calls.organizationId, org.id), eq(schema.calls.providerCallId, update.providerCallId)) });
    let call = existing;
    if (existing) {
      if (existing.recoveryTriggeredAt) return { call: existing, alreadyHandled: true as const };
      [call] = await tx.update(schema.calls).set({ status, durationSeconds: update.durationSeconds, endedAt: now }).where(eq(schema.calls.id, existing.id)).returning();
    } else {
      [call] = await tx
        .insert(schema.calls)
        .values({ organizationId: org.id, phoneNumberId: number.id, direction: "INBOUND", status, fromE164: update.from, toE164: update.to, providerCallId: update.providerCallId, durationSeconds: update.durationSeconds, endedAt: now })
        .returning();
    }
    await incrementUsage(org.id, "CALLS", 1, tx);

    const contact = await upsertContact(tx, org.id, { phone: update.from, consentSource: missed ? "inbound_call" : undefined });
    await tx.update(schema.calls).set({ contactId: contact.id }).where(eq(schema.calls.id, call!.id));

    if (!missed) {
      // Answered: attach to an active lead if there is one, for the timeline.
      const lead = await tx.query.leads.findFirst({ where: and(eq(schema.leads.organizationId, org.id), eq(schema.leads.contactId, contact.id), isNull(schema.leads.deletedAt)), orderBy: [desc(schema.leads.createdAt)] });
      if (lead) {
        await tx.update(schema.calls).set({ leadId: lead.id }).where(eq(schema.calls.id, call!.id));
        await addActivity(tx, { ...ctx, actorLabel: "Phone" }, lead.id, "CALL", `Answered call (${update.durationSeconds ?? 0}s)`, { callId: call!.id });
      }
      return { call: call!, alreadyHandled: false as const };
    }

    const { lead } = await findOrCreateActiveLead(tx, ctx, contact.id, "MISSED_CALL");
    await tx.update(schema.calls).set({ leadId: lead.id, recoveryTriggeredAt: now }).where(eq(schema.calls.id, call!.id));
    const { conversation } = await findOrCreateConversation(tx, ctx, { contactId: contact.id, leadId: lead.id, phoneNumberId: number.id });
    await addActivity(tx, { ...ctx, actorLabel: "Phone" }, lead.id, "CALL", `Missed call (${update.outcome.toLowerCase()})`, { callId: call!.id });
    await enqueue({ type: "missed-call.recover", organizationId: org.id, idempotencyKey: `missed-call:${call!.id}`, priority: 20, payload: { callId: call!.id, leadId: lead.id, conversationId: conversation.id, contactId: contact.id } }, tx);
    return { call: call!, lead, conversation, alreadyHandled: false as const };
  });

  if (out.alreadyHandled) return { missed, callId: out.call.id };
  logger.info({ callId: out.call.id, organizationId: org.id, outcome: update.outcome }, missed ? "missed call recorded" : "call answered");
  return { missed, callId: out.call.id, leadId: "lead" in out ? out.lead?.id : undefined };
}

/** Worker: run the MISSED_CALL automations for a recorded missed call. */
export async function runMissedCallRecovery(payload: { callId: string; leadId: string; conversationId: string; contactId: string }) {
  const db = await getDb();
  const call = await db.query.calls.findFirst({ where: eq(schema.calls.id, payload.callId) });
  if (!call) return;
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, call.organizationId) });
  if (!org) return;
  const ctx = systemContext(org.id, org.isDemo, `recover:${call.id}`);
  const contact = await db.query.contacts.findFirst({ where: eq(schema.contacts.id, payload.contactId), columns: { smsOptOutAt: true } });
  if (contact?.smsOptOutAt) {
    await addActivity(db, ctx, payload.leadId, "SYSTEM", "Text-back skipped: contact has opted out of SMS");
    return;
  }
  const res = await fireTrigger(ctx, "MISSED_CALL", { key: `missed_call:${call.id}`, leadId: payload.leadId, conversationId: payload.conversationId, contactId: payload.contactId });
  logger.info({ callId: call.id, ...res }, "missed-call automations complete");
}

export async function listCalls(ctx: TenantContext, opts: { page?: number; pageSize?: number; status?: "MISSED" | "ANSWERED" } = {}) {
  requirePermission(ctx, "leads:read");
  const db = await getDb();
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(100, opts.pageSize ?? 30);
  const where = and(
    eq(schema.calls.organizationId, ctx.organizationId),
    opts.status === "MISSED" ? sql`${schema.calls.status} in ('MISSED','BUSY','FAILED','VOICEMAIL')` : opts.status === "ANSWERED" ? eq(schema.calls.status, "ANSWERED") : undefined,
  );
  const [items, [{ total }]] = await Promise.all([
    db
      .select({ id: schema.calls.id, status: schema.calls.status, fromE164: schema.calls.fromE164, toE164: schema.calls.toE164, durationSeconds: schema.calls.durationSeconds, startedAt: schema.calls.startedAt, leadId: schema.calls.leadId, recoveryTriggeredAt: schema.calls.recoveryTriggeredAt, contact: { firstName: schema.contacts.firstName, lastName: schema.contacts.lastName } })
      .from(schema.calls)
      .leftJoin(schema.contacts, eq(schema.calls.contactId, schema.contacts.id))
      .where(where)
      .orderBy(desc(schema.calls.startedAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.calls).where(where),
  ]);
  return { items, page, pageSize, total };
}
