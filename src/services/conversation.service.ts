import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema, type DbOrTx } from "@/db/client";
import { audit } from "@/lib/audit";
import { nextAllowedTime } from "@/lib/automation/quiet-hours";
import { badRequest, notFound, planLimit, rateLimited } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { logger } from "@/lib/observability/logger";
import { getMessagingProvider, webhookBaseUrl, type InboundSms } from "@/lib/providers/messaging";
import { rateLimit, RULES } from "@/lib/rate-limit";
import { requirePermission, systemContext, type TenantContext } from "@/lib/tenancy/context";
import { assertWithinLimit, incrementUsage } from "./billing.service";
import { addActivity, findOrCreateActiveLead, touchLeadContact, upsertContact } from "./lead.service";
import { notifyOrganization } from "./notification.service";
import { fireTrigger } from "@/lib/automation/engine";

export const OPT_OUT_KEYWORDS = ["stop", "stopall", "unsubscribe", "cancel", "end", "quit"];
export const OPT_IN_KEYWORDS = ["start", "unstop", "yes"];
const MAX_SMS_LENGTH = 1200;

// ---------------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------------

export interface ConversationListQuery {
  filter?: "all" | "needs_human" | "ai" | "human" | "unread" | "resolved";
  search?: string;
  page?: number;
  pageSize?: number;
}

export async function listConversations(ctx: TenantContext, q: ConversationListQuery) {
  requirePermission(ctx, "conversations:read");
  const db = await getDb();
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, q.pageSize ?? 30));
  const where: SQL[] = [eq(schema.conversations.organizationId, ctx.organizationId)];
  switch (q.filter) {
    case "needs_human":
      where.push(eq(schema.conversations.status, "NEEDS_HUMAN"));
      break;
    case "ai":
      where.push(eq(schema.conversations.handler, "AI"), inArray(schema.conversations.status, ["OPEN", "WAITING_CUSTOMER"]));
      break;
    case "human":
      where.push(eq(schema.conversations.handler, "HUMAN"), inArray(schema.conversations.status, ["OPEN", "WAITING_CUSTOMER", "NEEDS_HUMAN"]));
      break;
    case "unread":
      where.push(sql`${schema.conversations.unreadCount} > 0`);
      break;
    case "resolved":
      where.push(inArray(schema.conversations.status, ["RESOLVED", "CLOSED"]));
      break;
    default:
      where.push(inArray(schema.conversations.status, ["OPEN", "WAITING_CUSTOMER", "NEEDS_HUMAN"]));
  }
  if (q.search) {
    const s = `%${q.search.trim()}%`;
    const digits = q.search.replace(/\D/g, "");
    const cond = or(sql`${schema.contacts.firstName} ilike ${s}`, sql`${schema.contacts.lastName} ilike ${s}`, digits.length >= 4 ? sql`${schema.contacts.phoneE164} like ${"%" + digits + "%"}` : sql`false`);
    if (cond) where.push(cond);
  }
  const rows = await db
    .select({
      id: schema.conversations.id,
      leadId: schema.conversations.leadId,
      handler: schema.conversations.handler,
      status: schema.conversations.status,
      assignedToUserId: schema.conversations.assignedToUserId,
      unreadCount: schema.conversations.unreadCount,
      lastMessageAt: schema.conversations.lastMessageAt,
      lastMessagePreview: schema.conversations.lastMessagePreview,
      handoffReason: schema.conversations.handoffReason,
      aiTurns: schema.conversations.aiTurns,
      contact: { id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, phoneE164: schema.contacts.phoneE164, smsOptOutAt: schema.contacts.smsOptOutAt },
    })
    .from(schema.conversations)
    .innerJoin(schema.contacts, eq(schema.conversations.contactId, schema.contacts.id))
    .where(and(...where))
    .orderBy(desc(sql`coalesce(${schema.conversations.lastMessageAt}, ${schema.conversations.createdAt})`))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.conversations)
    .innerJoin(schema.contacts, eq(schema.conversations.contactId, schema.contacts.id))
    .where(and(...where));
  return { items: rows, page, pageSize, total };
}

export async function getConversation(ctx: TenantContext, conversationId: string) {
  requirePermission(ctx, "conversations:read");
  const db = await getDb();
  const convo = await db.query.conversations.findFirst({ where: and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId)) });
  if (!convo) throw notFound("Conversation not found");
  const [contact, messages, lead] = await Promise.all([
    db.query.contacts.findFirst({ where: eq(schema.contacts.id, convo.contactId) }),
    db.query.messages.findMany({ where: eq(schema.messages.conversationId, convo.id), orderBy: [asc(schema.messages.createdAt)], limit: 500 }),
    convo.leadId ? db.query.leads.findFirst({ where: and(eq(schema.leads.id, convo.leadId), eq(schema.leads.organizationId, ctx.organizationId)) }) : null,
  ]);
  return { conversation: convo, contact: contact!, messages, lead: lead ?? null };
}

export async function markRead(ctx: TenantContext, conversationId: string) {
  requirePermission(ctx, "conversations:read");
  const db = await getDb();
  const rows = await db.update(schema.conversations).set({ unreadCount: 0 }).where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId))).returning({ id: schema.conversations.id });
  if (!rows.length) throw notFound("Conversation not found");
}

// ---------------------------------------------------------------------------------------------
// Conversation lifecycle
// ---------------------------------------------------------------------------------------------

export async function findOrCreateConversation(db: DbOrTx, ctx: TenantContext, input: { contactId: string; leadId: string | null; phoneNumberId: string | null }) {
  const existing = await db.query.conversations.findFirst({
    where: and(eq(schema.conversations.organizationId, ctx.organizationId), eq(schema.conversations.contactId, input.contactId), inArray(schema.conversations.status, ["OPEN", "WAITING_CUSTOMER", "NEEDS_HUMAN"])),
    orderBy: [desc(schema.conversations.createdAt)],
  });
  if (existing) {
    if (!existing.leadId && input.leadId) await db.update(schema.conversations).set({ leadId: input.leadId }).where(eq(schema.conversations.id, existing.id));
    return { conversation: existing, created: false };
  }
  const [conversation] = await db
    .insert(schema.conversations)
    .values({ organizationId: ctx.organizationId, contactId: input.contactId, leadId: input.leadId, phoneNumberId: input.phoneNumberId, handler: "AI", status: "OPEN" })
    .returning();
  return { conversation, created: true };
}

export async function takeover(ctx: TenantContext, conversationId: string, opts: { assignToSelf?: boolean } = {}) {
  requirePermission(ctx, "conversations:takeover");
  const db = await getDb();
  const [row] = await db
    .update(schema.conversations)
    .set({ handler: "HUMAN", status: "OPEN", assignedToUserId: opts.assignToSelf === false ? undefined : ctx.userId, updatedAt: new Date() })
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId)))
    .returning();
  if (!row) throw notFound("Conversation not found");
  await audit(ctx, "conversation.takeover", { resourceType: "conversation", resourceId: row.id });
  if (row.leadId) await addActivity(db, ctx, row.leadId, "AI_HANDOFF", `${ctx.actorLabel} took over the conversation`);
  await cancelPendingFollowUps(db, { conversationId: row.id }, "human takeover");
  return row;
}

export async function resumeAi(ctx: TenantContext, conversationId: string) {
  requirePermission(ctx, "conversations:takeover");
  const db = await getDb();
  const [row] = await db
    .update(schema.conversations)
    .set({ handler: "AI", status: "OPEN", handoffReason: null, updatedAt: new Date() })
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId)))
    .returning();
  if (!row) throw notFound("Conversation not found");
  await audit(ctx, "conversation.ai_resumed", { resourceType: "conversation", resourceId: row.id });
  if (row.leadId) await addActivity(db, ctx, row.leadId, "SYSTEM", `${ctx.actorLabel} handed the conversation back to the assistant`);
  return row;
}

export async function pauseAi(ctx: TenantContext, conversationId: string) {
  requirePermission(ctx, "conversations:takeover");
  const db = await getDb();
  const [row] = await db
    .update(schema.conversations)
    .set({ handler: "PAUSED", updatedAt: new Date() })
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId)))
    .returning();
  if (!row) throw notFound("Conversation not found");
  return row;
}

export async function assignConversation(ctx: TenantContext, conversationId: string, userId: string | null) {
  requirePermission(ctx, "conversations:write");
  const db = await getDb();
  if (userId) {
    const m = await db.query.memberships.findFirst({ where: and(eq(schema.memberships.organizationId, ctx.organizationId), eq(schema.memberships.userId, userId)), columns: { id: true } });
    if (!m) throw badRequest("Assignee is not a member of this organization");
  }
  const [row] = await db
    .update(schema.conversations)
    .set({ assignedToUserId: userId, updatedAt: new Date() })
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId)))
    .returning();
  if (!row) throw notFound("Conversation not found");
  return row;
}

export async function resolveConversation(ctx: TenantContext, conversationId: string, resolved = true) {
  requirePermission(ctx, "conversations:write");
  const db = await getDb();
  const [row] = await db
    .update(schema.conversations)
    .set(resolved ? { status: "RESOLVED", resolvedAt: new Date(), updatedAt: new Date() } : { status: "OPEN", resolvedAt: null, updatedAt: new Date() })
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId)))
    .returning();
  if (!row) throw notFound("Conversation not found");
  if (resolved) await cancelPendingFollowUps(db, { conversationId: row.id }, "resolved");
  return row;
}

export async function addConversationNote(ctx: TenantContext, conversationId: string, note: string) {
  requirePermission(ctx, "conversations:write");
  const db = await getDb();
  const convo = await db.query.conversations.findFirst({ where: and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId)) });
  if (!convo) throw notFound("Conversation not found");
  const [row] = await db
    .insert(schema.messages)
    .values({ organizationId: ctx.organizationId, conversationId, direction: "OUTBOUND", sender: "SYSTEM", senderUserId: ctx.userId, body: note.trim(), status: "RECEIVED", metadata: { internalNote: true } })
    .returning();
  if (convo.leadId) await addActivity(db, ctx, convo.leadId, "NOTE", note.trim());
  return row;
}

// ---------------------------------------------------------------------------------------------
// Outbound
// ---------------------------------------------------------------------------------------------

export interface SendMessageInput {
  conversationId: string;
  body: string;
  sender: "USER" | "AI" | "SYSTEM";
  /** Idempotency key for automated sends (unique per org). */
  sourceKey?: string;
  /** Automated sends respect quiet hours; when deferred the function returns { deferredUntil }. */
  automated?: boolean;
  metadata?: Record<string, unknown>;
}

export type SendMessageResult = { message: typeof schema.messages.$inferSelect } | { deferredUntil: Date } | { skipped: "opted_out" | "duplicate" | "no_number" };

/**
 * Sends an SMS in a conversation. Enforces opt-out, plan limits, per-conversation rate limits,
 * quiet hours for automated sends and source-key idempotency. Demo orgs use the simulated provider.
 */
export async function sendMessage(ctx: TenantContext, input: SendMessageInput): Promise<SendMessageResult> {
  if (input.sender === "USER") requirePermission(ctx, "conversations:write");
  const db = await getDb();
  const body = input.body.trim();
  if (!body) throw badRequest("Message cannot be empty");
  if (body.length > MAX_SMS_LENGTH) throw badRequest(`Message is too long (max ${MAX_SMS_LENGTH} characters)`);

  const convo = await db.query.conversations.findFirst({ where: and(eq(schema.conversations.id, input.conversationId), eq(schema.conversations.organizationId, ctx.organizationId)) });
  if (!convo) throw notFound("Conversation not found");
  const contact = await db.query.contacts.findFirst({ where: eq(schema.contacts.id, convo.contactId) });
  if (!contact) throw notFound("Contact not found");
  if (contact.smsOptOutAt) return { skipped: "opted_out" };

  if (input.sourceKey) {
    const dup = await db.query.messages.findFirst({ where: and(eq(schema.messages.organizationId, ctx.organizationId), eq(schema.messages.sourceKey, input.sourceKey)), columns: { id: true } });
    if (dup) return { skipped: "duplicate" };
  }

  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, ctx.organizationId) });
  if (!org) throw notFound();
  if (input.automated) {
    const ai = await db.query.aiConfigurations.findFirst({ where: eq(schema.aiConfigurations.organizationId, ctx.organizationId) });
    if (ai?.respectQuietHours) {
      const allowed = nextAllowedTime(new Date(), org.timezone, ai.quietHoursStart, ai.quietHoursEnd);
      if (allowed.getTime() > Date.now() + 60_000) return { deferredUntil: allowed };
    }
  }

  // WEB conversations are the in-app assistant sandbox: no carrier, no usage, no quiet hours.
  if (convo.channel === "WEB") {
    const [message] = await db
      .insert(schema.messages)
      .values({ organizationId: ctx.organizationId, conversationId: convo.id, direction: "OUTBOUND", sender: input.sender, senderUserId: input.sender === "USER" ? ctx.userId : null, body, status: "DELIVERED", sourceKey: input.sourceKey ?? null, metadata: input.metadata, deliveredAt: new Date() })
      .returning();
    await db.update(schema.conversations).set({ lastMessageAt: new Date(), lastMessagePreview: body.slice(0, 120), lastBusinessMessageAt: new Date(), updatedAt: new Date() }).where(eq(schema.conversations.id, convo.id));
    return { message };
  }

  const from = await resolveFromNumber(db, ctx.organizationId, convo.phoneNumberId);
  if (!from) return { skipped: "no_number" };

  const rl = await rateLimit(`sms:convo:${convo.id}`, RULES.smsPerConversation);
  if (!rl.allowed) throw rateLimited("Too many messages to this customer in a short time.");
  try {
    await assertWithinLimit(ctx.organizationId, "SMS_SENT");
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as { code: string }).code === "PLAN_LIMIT") {
      await notifyOrganization(ctx.organizationId, { type: "BILLING", title: "Message limit reached", body: "Your plan's monthly message limit has been reached. Upgrade to keep texting customers.", href: "/app/settings/billing", roles: ["OWNER", "ADMIN"], dedupeKey: `sms-limit:${new Date().toISOString().slice(0, 7)}` });
      throw planLimit("Monthly message limit reached. Upgrade your plan to keep sending.");
    }
    throw err;
  }

  const [message] = await db
    .insert(schema.messages)
    .values({
      organizationId: ctx.organizationId,
      conversationId: convo.id,
      direction: "OUTBOUND",
      sender: input.sender,
      senderUserId: input.sender === "USER" ? ctx.userId : null,
      body,
      status: "QUEUED",
      sourceKey: input.sourceKey ?? null,
      metadata: input.metadata,
    })
    .returning();

  const provider = getMessagingProvider({ isDemo: ctx.isDemo || org.isDemo });
  const now = new Date();
  try {
    const res = await provider.send({ to: contact.phoneE164, from: from.e164, body, statusCallbackUrl: `${webhookBaseUrl()}/api/webhooks/twilio/sms/status`, clientReference: message.id });
    const [updated] = await db
      .update(schema.messages)
      .set({ providerMessageId: res.providerMessageId, status: res.status, segments: res.segments, errorCode: res.errorCode, errorMessage: res.errorMessage, deliveredAt: res.status === "DELIVERED" ? now : null })
      .where(eq(schema.messages.id, message.id))
      .returning();
    await incrementUsage(ctx.organizationId, "SMS_SENT", res.segments);
    await db
      .update(schema.conversations)
      .set({ lastMessageAt: now, lastMessagePreview: body.slice(0, 120), lastBusinessMessageAt: now, status: convo.handler === "HUMAN" ? convo.status : "WAITING_CUSTOMER", updatedAt: now })
      .where(eq(schema.conversations.id, convo.id));
    if (convo.leadId) {
      await touchLeadContact(db, convo.leadId, now);
      await addActivity(db, ctx, convo.leadId, "SMS", `${input.sender === "AI" ? "Assistant" : input.sender === "USER" ? ctx.actorLabel : "System"} sent: ${body.slice(0, 140)}`, { messageId: message.id, direction: "OUTBOUND" });
    }
    if (res.status === "FAILED") logger.warn({ messageId: message.id, errorCode: res.errorCode }, "sms send failed");
    return { message: updated };
  } catch (err) {
    await db.update(schema.messages).set({ status: "FAILED", errorMessage: err instanceof Error ? err.message.slice(0, 500) : "send failed" }).where(eq(schema.messages.id, message.id));
    throw err;
  }
}

async function resolveFromNumber(db: DbOrTx, organizationId: string, preferredId: string | null) {
  if (preferredId) {
    const n = await db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.id, preferredId), eq(schema.phoneNumbers.organizationId, organizationId), eq(schema.phoneNumbers.status, "ACTIVE")) });
    if (n) return n;
  }
  return db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.organizationId, organizationId), eq(schema.phoneNumbers.status, "ACTIVE"), eq(schema.phoneNumbers.smsEnabled, true)), orderBy: [asc(schema.phoneNumbers.createdAt)] });
}

// ---------------------------------------------------------------------------------------------
// Inbound (called from verified webhooks and the demo simulator)
// ---------------------------------------------------------------------------------------------

export async function handleInboundSms(providerName: "twilio" | "simulated", inbound: InboundSms): Promise<{ handled: boolean; conversationId?: string; reason?: string }> {
  const db = await getDb();
  const number = await db.query.phoneNumbers.findFirst({ where: eq(schema.phoneNumbers.e164, inbound.to) });
  if (!number) return { handled: false, reason: "unknown_number" };
  const org = await db.query.organizations.findFirst({ where: and(eq(schema.organizations.id, number.organizationId), isNull(schema.organizations.deletedAt)) });
  if (!org) return { handled: false, reason: "org_missing" };
  if (org.isDemo && providerName !== "simulated") return { handled: false, reason: "demo_org_real_provider" };

  const ctx = systemContext(org.id, org.isDemo, `sms:${inbound.providerMessageId}`);
  const text = inbound.body.trim();
  const keyword = text.toLowerCase().replace(/[^a-z]/g, "");
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const contact = await upsertContact(tx, org.id, { phone: inbound.from, consentSource: "inbound_sms" });

    // Opt-out / opt-in keywords (carrier-level STOP is also handled by Twilio; we mirror it).
    if (OPT_OUT_KEYWORDS.includes(keyword)) {
      await tx.update(schema.contacts).set({ smsOptOutAt: now, updatedAt: now }).where(eq(schema.contacts.id, contact.id));
      await tx.update(schema.conversations).set({ status: "CLOSED", handler: "PAUSED", updatedAt: now }).where(and(eq(schema.conversations.contactId, contact.id), inArray(schema.conversations.status, ["OPEN", "WAITING_CUSTOMER", "NEEDS_HUMAN"])));
      await tx.update(schema.leads).set({ status: "DO_NOT_CONTACT", updatedAt: now }).where(and(eq(schema.leads.contactId, contact.id), isNull(schema.leads.deletedAt), inArray(schema.leads.status, ["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT"])));
      await cancelPendingFollowUps(tx, { contactId: contact.id }, "opt-out");
      return { optOut: true as const };
    }
    if (OPT_IN_KEYWORDS.includes(keyword) && contact.smsOptOutAt) {
      await tx.update(schema.contacts).set({ smsOptOutAt: null, smsConsentAt: now, smsConsentSource: "inbound_sms_optin", updatedAt: now }).where(eq(schema.contacts.id, contact.id));
    }

    const { lead, created: leadCreated } = await findOrCreateActiveLead(tx, ctx, contact.id, "INBOUND_SMS");
    const { conversation, created: convoCreated } = await findOrCreateConversation(tx, ctx, { contactId: contact.id, leadId: lead.id, phoneNumberId: number.id });

    const inserted = await tx
      .insert(schema.messages)
      .values({ organizationId: org.id, conversationId: conversation.id, direction: "INBOUND", sender: "CUSTOMER", body: text, status: "RECEIVED", providerMessageId: inbound.providerMessageId, metadata: { numMedia: inbound.numMedia } })
      .onConflictDoNothing({ target: [schema.messages.organizationId, schema.messages.providerMessageId] })
      .returning({ id: schema.messages.id });
    if (!inserted.length) return { duplicate: true as const, conversationId: conversation.id };

    const reopen = conversation.status === "RESOLVED" || conversation.status === "CLOSED";
    await tx
      .update(schema.conversations)
      .set({
        lastMessageAt: now,
        lastMessagePreview: text.slice(0, 120),
        lastCustomerMessageAt: now,
        unreadCount: sql`${schema.conversations.unreadCount} + 1`,
        status: reopen ? "OPEN" : conversation.status === "WAITING_CUSTOMER" ? "OPEN" : conversation.status,
        updatedAt: now,
      })
      .where(eq(schema.conversations.id, conversation.id));
    await touchLeadContact(tx, lead.id, now);
    if (lead.status === "NEW") await tx.update(schema.leads).set({ status: "CONTACTED" }).where(eq(schema.leads.id, lead.id));
    await addActivity(tx, { ...ctx, actorLabel: "Customer" }, lead.id, "SMS", `Customer: ${text.slice(0, 140)}`, { messageId: inserted[0].id, direction: "INBOUND" });
    await cancelPendingFollowUps(tx, { conversationId: conversation.id }, "customer replied");
    await incrementUsage(org.id, "SMS_RECEIVED", 1, tx);

    const handler = conversation.handler;
    if (handler === "AI") {
      await enqueue({ type: "conversation.ai-reply", payload: { conversationId: conversation.id, triggerMessageId: inserted[0].id }, organizationId: org.id, idempotencyKey: `ai-reply:${inserted[0].id}`, priority: 10 }, tx);
    }
    return { conversationId: conversation.id, leadId: lead.id, handler, leadCreated, convoCreated, messageId: inserted[0].id, contactName: [contact.firstName, contact.lastName].filter(Boolean).join(" ") || inbound.from };
  });

  if ("optOut" in result) return { handled: true, reason: "opt_out" };
  if ("duplicate" in result) return { handled: true, conversationId: result.conversationId, reason: "duplicate" };

  // Post-commit side effects.
  if (result.handler !== "AI") {
    await notifyOrganization(org.id, {
      type: "HUMAN_NEEDED",
      title: `New text from ${result.contactName}`,
      body: text.slice(0, 160),
      href: `/app/conversations/${result.conversationId}`,
      userIds: undefined,
      roles: ["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"],
      dedupeKey: `inbound:${result.messageId}`,
    });
  }
  await fireTrigger(ctx, "INBOUND_SMS", { key: `inbound_sms:${result.messageId}`, leadId: result.leadId, conversationId: result.conversationId, contactId: undefined });
  return { handled: true, conversationId: result.conversationId };
}

export async function handleDeliveryStatus(update: { providerMessageId: string; status: "QUEUED" | "SENT" | "DELIVERED" | "FAILED" | "UNDELIVERED"; errorCode?: string; errorMessage?: string }) {
  const db = await getDb();
  const [row] = await db
    .update(schema.messages)
    .set({ status: update.status, errorCode: update.errorCode, errorMessage: update.errorMessage, deliveredAt: update.status === "DELIVERED" ? new Date() : undefined })
    .where(eq(schema.messages.providerMessageId, update.providerMessageId))
    .returning({ id: schema.messages.id, organizationId: schema.messages.organizationId, conversationId: schema.messages.conversationId });
  if (row && (update.status === "FAILED" || update.status === "UNDELIVERED")) {
    logger.warn({ messageId: row.id, errorCode: update.errorCode }, "sms delivery failed");
  }
  return row ?? null;
}

export async function cancelPendingFollowUps(db: DbOrTx, scope: { conversationId?: string; contactId?: string; estimateId?: string; leadId?: string }, reason: string) {
  const where: SQL[] = [eq(schema.scheduledFollowUps.status, "PENDING"), eq(schema.scheduledFollowUps.cancelOnReply, true)];
  if (scope.conversationId) where.push(eq(schema.scheduledFollowUps.conversationId, scope.conversationId));
  else if (scope.estimateId) where.push(eq(schema.scheduledFollowUps.estimateId, scope.estimateId));
  else if (scope.leadId) where.push(eq(schema.scheduledFollowUps.leadId, scope.leadId));
  else if (scope.contactId) {
    const convos = await db.query.conversations.findMany({ where: eq(schema.conversations.contactId, scope.contactId), columns: { id: true } });
    if (!convos.length) return 0;
    where.push(inArray(schema.scheduledFollowUps.conversationId, convos.map((c) => c.id)));
  } else return 0;
  const rows = await db.update(schema.scheduledFollowUps).set({ status: "CANCELLED", cancelledReason: reason }).where(and(...where)).returning({ id: schema.scheduledFollowUps.id });
  return rows.length;
}
