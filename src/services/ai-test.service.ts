import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { runAiReply } from "@/lib/ai/agent";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";
import { upsertContact } from "./lead.service";

/**
 * In-app assistant sandbox used by onboarding ("Test conversation") and Settings → AI.
 * Runs the real agent against the real configuration, but on a WEB-channel conversation that never
 * touches the carrier. The sandbox contact is per user so teammates do not collide.
 */
const SANDBOX_PHONE = "+19999999999";

export async function runSandboxTurn(ctx: TenantContext, input: { message: string; reset?: boolean }) {
  requirePermission(ctx, "ai:read");
  const db = await getDb();
  const contact = await upsertContact(db, ctx.organizationId, { phone: SANDBOX_PHONE, firstName: "Sandbox", lastName: "Customer" });

  let convo = await db.query.conversations.findFirst({
    where: and(eq(schema.conversations.organizationId, ctx.organizationId), eq(schema.conversations.contactId, contact.id), eq(schema.conversations.channel, "WEB"), eq(schema.conversations.assignedToUserId, ctx.userId)),
  });
  if (convo && input.reset) {
    await db.delete(schema.conversations).where(eq(schema.conversations.id, convo.id));
    if (convo.leadId) await db.delete(schema.leads).where(eq(schema.leads.id, convo.leadId));
    convo = undefined;
  }
  if (!convo) {
    const [lead] = await db.insert(schema.leads).values({ organizationId: ctx.organizationId, contactId: contact.id, source: "OTHER", notes: "Assistant sandbox — not a real customer", status: "NEW" }).returning();
    [convo] = await db
      .insert(schema.conversations)
      .values({ organizationId: ctx.organizationId, contactId: contact.id, leadId: lead.id, channel: "WEB", handler: "AI", status: "OPEN", assignedToUserId: ctx.userId })
      .returning();
  }

  const [inbound] = await db
    .insert(schema.messages)
    .values({ organizationId: ctx.organizationId, conversationId: convo.id, direction: "INBOUND", sender: "CUSTOMER", body: input.message.trim(), status: "RECEIVED", metadata: { sandbox: true } })
    .returning();
  await db.update(schema.conversations).set({ handler: "AI", status: "OPEN", lastMessageAt: new Date(), lastCustomerMessageAt: new Date(), updatedAt: new Date() }).where(eq(schema.conversations.id, convo.id));

  const result = await runAiReply(convo.id, { triggerMessageId: inbound.id });
  const messages = await db.query.messages.findMany({ where: eq(schema.messages.conversationId, convo.id), orderBy: [asc(schema.messages.createdAt)] });
  const lead = convo.leadId ? await db.query.leads.findFirst({ where: eq(schema.leads.id, convo.leadId) }) : null;
  const fresh = await db.query.conversations.findFirst({ where: eq(schema.conversations.id, convo.id) });
  return {
    conversationId: convo.id,
    outcome: result,
    handler: fresh?.handler,
    handoffReason: fresh?.handoffReason ?? null,
    messages: messages.map((m) => ({ id: m.id, direction: m.direction, sender: m.sender, body: m.body, createdAt: m.createdAt })),
    lead: lead ? { status: lead.status, details: lead.details, serviceRequested: lead.serviceRequested, priority: lead.priority } : null,
  };
}
