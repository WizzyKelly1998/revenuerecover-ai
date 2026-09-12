import { describe, expect, it, beforeEach } from "vitest";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { SimulatedMessagingProvider } from "@/lib/providers/messaging";
import { recordCallOutcome, recordInboundCallStart } from "@/services/call.service";
import { handleInboundSms } from "@/services/conversation.service";
import { Worker } from "@/worker/runner";
import { createTenant } from "../helpers/factories";

const CALLER = "+15125550142";

async function inbound(to: string, body: string, id = `SM${Math.random().toString(36).slice(2)}`) {
  return handleInboundSms("simulated", { providerMessageId: id, from: CALLER, to, body, receivedAt: new Date(), numMedia: 0 });
}

describe("missed call → text-back → AI qualification → appointment request", () => {
  beforeEach(() => SimulatedMessagingProvider.reset());

  it("runs the full recovery chain through the same code paths as production webhooks", async () => {
    const { org, number, ctx } = await createTenant({ name: "Hill Country Air" });
    const db = await getDb();
    await db.insert(schema.knowledgeEntries).values({ organizationId: org.id, type: "PRICING", title: "Diagnostic visit", content: "Waived with same-day repair.", priceMinCents: 8900, priceMaxCents: 12900 });
    const worker = new Worker({ concurrency: 2, pollIntervalMs: 10 });

    // 1. Call arrives, owner does not answer.
    await recordInboundCallStart("simulated", { providerCallId: "CA1", from: CALLER, to: number!.e164 });
    const outcome = await recordCallOutcome("simulated", { providerCallId: "CA1", from: CALLER, to: number!.e164, outcome: "MISSED", durationSeconds: null });
    expect(outcome.missed).toBe(true);
    expect(outcome.leadId).toBeTruthy();

    // Duplicate status webhook must not create a second lead or job.
    await recordCallOutcome("simulated", { providerCallId: "CA1", from: CALLER, to: number!.e164, outcome: "MISSED", durationSeconds: null });
    const jobs = await db.query.jobs.findMany({ where: eq(schema.jobs.type, "missed-call.recover") });
    expect(jobs).toHaveLength(1);

    // 2. Worker sends the text-back.
    await worker.drain();
    expect(SimulatedMessagingProvider.outbox).toHaveLength(1);
    expect(SimulatedMessagingProvider.outbox[0].to).toBe(CALLER);
    expect(SimulatedMessagingProvider.outbox[0].body).toContain("Hill Country Air");

    const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, outcome.leadId!) });
    expect(lead?.source).toBe("MISSED_CALL");
    const followUps = await db.query.scheduledFollowUps.findMany({ where: eq(schema.scheduledFollowUps.leadId, lead!.id) });
    expect(followUps.length).toBe(2); // default sequence day 1, day 3
    const notes = await db.query.notifications.findMany({ where: eq(schema.notifications.organizationId, org.id) });
    expect(notes.some((n) => n.type === "MISSED_CALL")).toBe(true);

    // 3. Customer replies; follow-ups are cancelled; AI asks for the address.
    const r1 = await inbound(number!.e164, "My AC stopped blowing cold air", "SM1");
    expect(r1.handled).toBe(true);
    await worker.drain();
    const cancelled = await db.query.scheduledFollowUps.findMany({ where: eq(schema.scheduledFollowUps.leadId, lead!.id) });
    expect(cancelled.every((f) => f.status === "CANCELLED")).toBe(true);
    expect(SimulatedMessagingProvider.outbox.at(-1)!.body.toLowerCase()).toContain("address");

    // Duplicate inbound webhook (same MessageSid) is ignored.
    const dup = await inbound(number!.e164, "My AC stopped blowing cold air", "SM1");
    expect(dup.reason).toBe("duplicate");

    // 4. Address + urgency → qualified, slots proposed.
    await inbound(number!.e164, "4412 Oak Hollow Dr Austin 78731", "SM2");
    await worker.drain();
    await inbound(number!.e164, "Today if possible", "SM3");
    await worker.drain();
    const qualified = await db.query.leads.findFirst({ where: eq(schema.leads.id, lead!.id) });
    expect(qualified?.status).toBe("QUALIFIED");
    expect(qualified?.details.address).toContain("4412 Oak Hollow");
    expect(SimulatedMessagingProvider.outbox.at(-1)!.body).toMatch(/times|confirm/i);

    // 5. Customer accepts a slot → appointment request pending confirmation.
    await inbound(number!.e164, "Yes the first one works", "SM4");
    await worker.drain();
    const appts = await db.query.appointments.findMany({ where: eq(schema.appointments.leadId, lead!.id) });
    expect(appts).toHaveLength(1);
    expect(appts[0].status).toBe("PENDING_CONFIRMATION");
    expect(appts[0].createdBy).toBe("AI");

    // 6. Business confirms → lead APPOINTMENT_BOOKED, confirmation SMS sent by automation.
    const { updateAppointment } = await import("@/services/appointment.service");
    await updateAppointment(ctx, appts[0].id, { status: "CONFIRMED" });
    await worker.drain();
    const booked = await db.query.leads.findFirst({ where: eq(schema.leads.id, lead!.id) });
    expect(booked?.status).toBe("APPOINTMENT_BOOKED");
    expect(SimulatedMessagingProvider.outbox.at(-1)!.body).toMatch(/booked/i);

    // 7. Marking the job complete records revenue.
    const { updateLead } = await import("@/services/lead.service");
    await updateLead(ctx, lead!.id, { estimatedValueCents: 42000 });
    await updateAppointment(ctx, appts[0].id, { status: "COMPLETED" });
    const won = await db.query.leads.findFirst({ where: eq(schema.leads.id, lead!.id) });
    expect(won?.status).toBe("WON");
    expect(won?.recoveredValueCents).toBe(42000);

    // 8. Dashboard reflects it.
    const { getDashboard, resolveRange } = await import("@/services/analytics.service");
    const dash = await getDashboard(ctx, resolveRange("7d"));
    expect(dash.current.missedCalls).toBe(1);
    expect(dash.current.revenueRecoveredCents).toBe(42000);
    expect(dash.current.wonLeads).toBe(1);

    // Every AI turn was recorded for cost control.
    const usage = await db.query.aiUsageRecords.findMany({ where: eq(schema.aiUsageRecords.organizationId, org.id), orderBy: [asc(schema.aiUsageRecords.createdAt)] });
    expect(usage.length).toBeGreaterThanOrEqual(4);
    const timeline = await db.query.leadActivities.findMany({ where: eq(schema.leadActivities.leadId, lead!.id) });
    expect(timeline.map((t) => t.type)).toEqual(expect.arrayContaining(["CREATED", "CALL", "SMS", "AI_QUALIFIED", "APPOINTMENT", "STATUS_CHANGED"]));
  });

  it("escalates emergencies to a human and stops replying", async () => {
    const { number, org } = await createTenant();
    const worker = new Worker({ concurrency: 1, pollIntervalMs: 10 });
    await recordCallOutcome("simulated", { providerCallId: "CA2", from: CALLER, to: number!.e164, outcome: "MISSED", durationSeconds: null });
    await worker.drain();
    await inbound(number!.e164, "There is water flooding my basement from the water heater", "SM10");
    await worker.drain();
    const db = await getDb();
    const convo = await db.query.conversations.findFirst({ where: eq(schema.conversations.organizationId, org.id) });
    expect(convo?.handler).toBe("HUMAN");
    expect(convo?.status).toBe("NEEDS_HUMAN");
    const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, convo!.leadId!) });
    expect(lead?.priority).toBe("URGENT");
    expect(lead?.isEmergency).toBe(true);
    const notes = await db.query.notifications.findMany({ where: eq(schema.notifications.organizationId, org.id) });
    expect(notes.some((n) => n.type === "HUMAN_NEEDED" && /URGENT/.test(n.title))).toBe(true);

    // The AI must not answer once a human owns the conversation.
    const before = SimulatedMessagingProvider.outbox.length;
    await inbound(number!.e164, "Are you coming?", "SM11");
    await worker.drain();
    expect(SimulatedMessagingProvider.outbox.length).toBe(before);
  });

  it("honours STOP and never messages an opted-out contact again", async () => {
    const { number, org, ctx } = await createTenant();
    const worker = new Worker({ concurrency: 1, pollIntervalMs: 10 });
    await recordCallOutcome("simulated", { providerCallId: "CA3", from: CALLER, to: number!.e164, outcome: "MISSED", durationSeconds: null });
    await worker.drain();
    expect(SimulatedMessagingProvider.outbox).toHaveLength(1);
    const res = await inbound(number!.e164, "STOP", "SM20");
    expect(res.reason).toBe("opt_out");
    await worker.drain();
    const db = await getDb();
    const contact = await db.query.contacts.findFirst({ where: eq(schema.contacts.organizationId, org.id) });
    expect(contact?.smsOptOutAt).toBeTruthy();
    const lead = await db.query.leads.findFirst({ where: eq(schema.leads.organizationId, org.id) });
    expect(lead?.status).toBe("DO_NOT_CONTACT");
    // A second missed call must not text them.
    await recordCallOutcome("simulated", { providerCallId: "CA4", from: CALLER, to: number!.e164, outcome: "MISSED", durationSeconds: null });
    await worker.drain();
    expect(SimulatedMessagingProvider.outbox).toHaveLength(1);
    // Manual send is refused too.
    const { sendMessage, findOrCreateConversation } = await import("@/services/conversation.service");
    const { conversation } = await findOrCreateConversation(db, ctx, { contactId: contact!.id, leadId: lead!.id, phoneNumberId: number!.id });
    const manual = await sendMessage(ctx, { conversationId: conversation.id, body: "hello?", sender: "USER" });
    expect(manual).toEqual({ skipped: "opted_out" });
  });

  it("does not text back on answered calls", async () => {
    const { number } = await createTenant();
    const worker = new Worker({ concurrency: 1, pollIntervalMs: 10 });
    const res = await recordCallOutcome("simulated", { providerCallId: "CA5", from: CALLER, to: number!.e164, outcome: "ANSWERED", durationSeconds: 95 });
    expect(res.missed).toBe(false);
    await worker.drain();
    expect(SimulatedMessagingProvider.outbox).toHaveLength(0);
  });
});
