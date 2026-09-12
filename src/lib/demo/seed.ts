import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { env } from "@/lib/env";
import { badRequest } from "@/lib/errors";
import { createOrganization } from "@/services/organization.service";
import { addActivity } from "@/services/lead.service";

/**
 * Creates a per-user demo workspace with realistic historical data so a prospect can explore
 * the dashboard, leads, conversations and analytics without connecting anything. The workspace
 * is flagged `isDemo`, which pins every provider to the simulator.
 */
export async function createDemoWorkspace(userId: string, meta: { sessionId?: string; ip: string | null; userAgent: string | null }) {
  if (!env().DEMO_ENABLED) throw badRequest("Demo mode is disabled on this deployment");
  const db = await getDb();
  const existing = await db
    .select({ id: schema.organizations.id })
    .from(schema.memberships)
    .innerJoin(schema.organizations, eq(schema.memberships.organizationId, schema.organizations.id))
    .where(and(eq(schema.memberships.userId, userId), eq(schema.organizations.isDemo, true)));
  if (existing.length) {
    const { switchActiveOrganization } = await import("@/lib/auth/session");
    if (meta.sessionId) await switchActiveOrganization(meta.sessionId, existing[0].id);
    return { organizationId: existing[0].id, created: false };
  }

  const org = await createOrganization(userId, { name: "Hill Country Air & Plumbing (Demo)", industry: "HVAC", timezone: "America/Chicago", city: "Austin", state: "TX", postalCode: "78731", forwardingPhone: "+15125550100" }, { ...meta, isDemo: true });
  const now = Date.now();
  const day = 86_400_000;

  await db.update(schema.organizations).set({ onboardingCompletedAt: new Date(), onboardingStep: 11, serviceArea: { radiusMiles: 35, cities: ["Austin", "Round Rock", "Cedar Park", "Pflugerville"] }, emergencyAvailable: true }).where(eq(schema.organizations.id, org.id));
  await db.update(schema.aiConfigurations).set({ agentName: "Riley", pricingGuidance: "Diagnostic visits are $89–$129. Repairs are quoted on site." }).where(eq(schema.aiConfigurations.organizationId, org.id));
  await db.insert(schema.knowledgeEntries).values([
    { organizationId: org.id, type: "SERVICE", title: "AC repair and maintenance", content: "Residential and light-commercial AC repair, tune-ups and refrigerant service." },
    { organizationId: org.id, type: "SERVICE", title: "Heating", content: "Furnace and heat pump repair and replacement." },
    { organizationId: org.id, type: "SERVICE", title: "Plumbing", content: "Water heaters, leaks, drain cleaning, fixture installs." },
    { organizationId: org.id, type: "PRICING", title: "Diagnostic visit", content: "Waived if you proceed with the repair the same day.", priceMinCents: 8900, priceMaxCents: 12900 },
    { organizationId: org.id, type: "FAQ", title: "Do you offer financing?", content: "Yes, through a third-party partner for jobs over $1,000. The office can share details." },
    { organizationId: org.id, type: "POLICY", title: "Cancellation", content: "Appointments can be rescheduled up to 2 hours before the window at no charge." },
  ]);
  const [number] = await db.insert(schema.phoneNumbers).values({ organizationId: org.id, e164: "+15125550100", friendlyName: "Main line (demo)", provider: "SIMULATED", status: "ACTIVE", forwardingPhone: "+15125550101" }).returning();

  const ctx = { organizationId: org.id, userId, actorLabel: "Demo seed" };
  const people = [
    ["Maria", "Gonzalez", "+15125550121", "AC not cooling", 42000, "WON", 6],
    ["James", "Whitfield", "+15125550122", "Water heater leaking", 185000, "WON", 9],
    ["Priya", "Natarajan", "+15125550123", "Furnace tune-up", 18900, "APPOINTMENT_BOOKED", 2],
    ["Derek", "Olsen", "+15125550124", "Thermostat replacement", 32000, "ESTIMATE_SENT", 3],
    ["Hannah", "Reyes", "+15125550125", "Drain clog", 24500, "QUALIFIED", 1],
    ["Tom", "Baker", "+15125550126", "Mini-split install quote", 620000, "ESTIMATE_SENT", 5],
    ["Alicia", "Chen", "+15125550127", "AC making noise", 27500, "WON", 12],
    ["Marcus", "Hill", "+15125550128", "No heat", 45000, "WON", 15],
    ["Sofia", "Ruiz", "+15125550129", "Garbage disposal", 21000, "LOST", 7],
    ["Ethan", "Park", "+15125550130", "Annual maintenance plan", 29900, "CONTACTED", 0],
    ["Grace", "Okafor", "+15125550131", "Heat pump replacement", 890000, "QUALIFIED", 4],
    ["Liam", "Foster", "+15125550132", "Leaking faucet", 16500, "WON", 20],
  ] as const;

  for (const [first, last, phone, service, value, status, daysAgo] of people) {
    const created = new Date(now - daysAgo * day - Math.floor(Math.random() * 6) * 3_600_000);
    const [contact] = await db.insert(schema.contacts).values({ organizationId: org.id, phoneE164: phone, firstName: first, lastName: last, smsConsentAt: created, smsConsentSource: "inbound_call", createdAt: created }).returning();
    const won = status === "WON";
    const [lead] = await db
      .insert(schema.leads)
      .values({
        organizationId: org.id,
        contactId: contact.id,
        status,
        source: "MISSED_CALL",
        serviceRequested: service,
        estimatedValueCents: value,
        recoveredValueCents: won ? value : null,
        wonAt: won ? new Date(created.getTime() + 2 * day) : null,
        lostAt: status === "LOST" ? new Date(created.getTime() + day) : null,
        location: "Austin, TX",
        details: { serviceRequested: service, address: "Austin, TX", urgency: "this week" },
        createdAt: created,
        lastContactAt: created,
      })
      .returning();
    await db.insert(schema.calls).values({ organizationId: org.id, phoneNumberId: number.id, contactId: contact.id, leadId: lead.id, direction: "INBOUND", status: "MISSED", fromE164: phone, toE164: number.e164, providerCallId: `SEED${lead.id.slice(0, 8)}`, startedAt: created, endedAt: created, recoveryTriggeredAt: created });
    const [convo] = await db
      .insert(schema.conversations)
      .values({ organizationId: org.id, contactId: contact.id, leadId: lead.id, phoneNumberId: number.id, handler: "AI", status: won || status === "LOST" ? "RESOLVED" : "WAITING_CUSTOMER", aiTurns: 3, lastMessageAt: created, lastMessagePreview: `Thanks! ${service.toLowerCase()} — got it.`, createdAt: created })
      .returning();
    const t = (m: number) => new Date(created.getTime() + m * 60_000);
    await db.insert(schema.messages).values([
      { organizationId: org.id, conversationId: convo.id, direction: "OUTBOUND", sender: "SYSTEM", body: `Hi ${first}, this is Hill Country Air & Plumbing. Sorry we missed your call! How can we help you today?`, status: "DELIVERED", providerMessageId: `SEED1${lead.id.slice(0, 8)}`, createdAt: t(0) },
      { organizationId: org.id, conversationId: convo.id, direction: "INBOUND", sender: "CUSTOMER", body: `${service}. Can someone come out?`, status: "RECEIVED", providerMessageId: `SEED2${lead.id.slice(0, 8)}`, createdAt: t(2) },
      { organizationId: org.id, conversationId: convo.id, direction: "OUTBOUND", sender: "AI", body: `Absolutely. What is the address for the job, and is this urgent or would sometime this week work?`, status: "DELIVERED", providerMessageId: `SEED3${lead.id.slice(0, 8)}`, createdAt: t(3) },
      { organizationId: org.id, conversationId: convo.id, direction: "INBOUND", sender: "CUSTOMER", body: `Austin, this week is fine`, status: "RECEIVED", providerMessageId: `SEED4${lead.id.slice(0, 8)}`, createdAt: t(6) },
      { organizationId: org.id, conversationId: convo.id, direction: "OUTBOUND", sender: "AI", body: `Thanks! ${service} — got it. The team will text you a couple of time windows shortly.`, status: "DELIVERED", providerMessageId: `SEED5${lead.id.slice(0, 8)}`, createdAt: t(7) },
    ]);
    await addActivity(db, ctx, lead.id, "CREATED", "Lead created from missed call");
    await addActivity(db, { ...ctx, actorLabel: "Riley" }, lead.id, "AI_QUALIFIED", `Assistant qualified the lead: ${service} in Austin, this week`);
    if (status === "APPOINTMENT_BOOKED" || won) {
      await db.insert(schema.appointments).values({ organizationId: org.id, contactId: contact.id, leadId: lead.id, title: service, serviceType: service, startsAt: new Date(now + (won ? -1 : 1) * day + 15 * 3_600_000), endsAt: new Date(now + (won ? -1 : 1) * day + 17 * 3_600_000), status: won ? "COMPLETED" : "CONFIRMED", confirmedAt: created, createdBy: "AI", calendarEventId: `internal:${lead.id}` });
    }
    if (status === "ESTIMATE_SENT") {
      await db.insert(schema.estimates).values({ organizationId: org.id, contactId: contact.id, leadId: lead.id, createdByUserId: userId, status: "SENT", title: service, amountCents: value, sentAt: new Date(created.getTime() + day), expiresAt: new Date(now + 14 * day), followUpsSent: 1, lastFollowUpAt: new Date(created.getTime() + 3 * day) });
    }
    await db.insert(schema.aiUsageRecords).values({ organizationId: org.id, conversationId: convo.id, provider: "simulated", model: "simulated", inputTokens: 900, outputTokens: 120, latencyMs: 1400, toolCalls: 2, outcome: "replied", createdAt: created });
  }
  // One conversation waiting on a human, so the "needs attention" surface is populated.
  const [c2] = await db.insert(schema.contacts).values({ organizationId: org.id, phoneE164: "+15125550140", firstName: "Nora", lastName: "Bennett", smsConsentAt: new Date(), smsConsentSource: "inbound_call" }).returning();
  const [l2] = await db.insert(schema.leads).values({ organizationId: org.id, contactId: c2.id, status: "CONTACTED", source: "MISSED_CALL", serviceRequested: "Complaint about last visit", priority: "HIGH", createdAt: new Date(now - 2 * 3_600_000) }).returning();
  const [cv2] = await db.insert(schema.conversations).values({ organizationId: org.id, contactId: c2.id, leadId: l2.id, phoneNumberId: number.id, handler: "HUMAN", status: "NEEDS_HUMAN", handoffReason: "Customer mentioned a complaint about a previous visit", aiTurns: 2, unreadCount: 1, lastMessageAt: new Date(now - 90 * 60_000), lastMessagePreview: "The tech left a mess last time and I want to talk to the owner." }).returning();
  await db.insert(schema.messages).values([
    { organizationId: org.id, conversationId: cv2.id, direction: "OUTBOUND", sender: "SYSTEM", body: "Hi Nora, this is Hill Country Air & Plumbing. Sorry we missed your call! How can we help you today?", status: "DELIVERED", providerMessageId: "SEEDN1", createdAt: new Date(now - 100 * 60_000) },
    { organizationId: org.id, conversationId: cv2.id, direction: "INBOUND", sender: "CUSTOMER", body: "The tech left a mess last time and I want to talk to the owner.", status: "RECEIVED", providerMessageId: "SEEDN2", createdAt: new Date(now - 90 * 60_000) },
    { organizationId: org.id, conversationId: cv2.id, direction: "OUTBOUND", sender: "AI", body: "I am sorry to hear that, Nora. I have flagged this for the owner and someone will reach out to you shortly.", status: "DELIVERED", providerMessageId: "SEEDN3", createdAt: new Date(now - 89 * 60_000) },
  ]);
  await db.insert(schema.notifications).values({ organizationId: org.id, userId, type: "HUMAN_NEEDED", title: "Nora Bennett needs a person", body: "Customer mentioned a complaint about a previous visit", href: `/app/conversations/${cv2.id}` });
  await db.insert(schema.usageRecords).values([
    { organizationId: org.id, period: new Date().toISOString().slice(0, 7), metric: "SMS_SENT", quantity: 212 },
    { organizationId: org.id, period: new Date().toISOString().slice(0, 7), metric: "SMS_RECEIVED", quantity: 148 },
    { organizationId: org.id, period: new Date().toISOString().slice(0, 7), metric: "AI_CONVERSATION", quantity: 38 },
    { organizationId: org.id, period: new Date().toISOString().slice(0, 7), metric: "AI_TOKENS", quantity: 412_000 },
    { organizationId: org.id, period: new Date().toISOString().slice(0, 7), metric: "CALLS", quantity: 61 },
  ]);
  return { organizationId: org.id, created: true };
}
