import type Anthropic from "@anthropic-ai/sdk";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { logger } from "@/lib/observability/logger";
import { captureException } from "@/lib/observability/errors";
import { rateLimit, RULES } from "@/lib/rate-limit";
import { systemContext } from "@/lib/tenancy/context";
import { CUSTOMER_FLOOD_LIMIT, detectPromptInjection, validateReply, wrapUntrusted } from "./guardrails";
import { buildSystemPrompt } from "./prompt";
import { getAIProvider, type SimulationHints } from "./provider";
import { executeTool, TOOL_DEFINITIONS, type ToolContext } from "./tools";

const MAX_TOOL_ROUNDS = 4;
const MAX_HISTORY = 30;
const MAX_TOKENS = 2048;

export type AgentOutcome = "replied" | "handoff" | "blocked" | "skipped" | "error";

/**
 * Generate and send the assistant's reply for a conversation. Called by the worker after an
 * inbound customer message. Every exit path is recorded in ai_usage_records.
 */
export async function runAiReply(conversationId: string, opts: { triggerMessageId?: string } = {}): Promise<{ outcome: AgentOutcome; reason?: string }> {
  const db = await getDb();
  const convo = await db.query.conversations.findFirst({ where: eq(schema.conversations.id, conversationId) });
  if (!convo) return { outcome: "skipped", reason: "conversation missing" };
  if (convo.handler !== "AI") return { outcome: "skipped", reason: `handler is ${convo.handler}` };
  if (convo.status === "RESOLVED" || convo.status === "CLOSED") return { outcome: "skipped", reason: "conversation closed" };

  const [org, ai, contact] = await Promise.all([
    db.query.organizations.findFirst({ where: eq(schema.organizations.id, convo.organizationId) }),
    db.query.aiConfigurations.findFirst({ where: eq(schema.aiConfigurations.organizationId, convo.organizationId) }),
    db.query.contacts.findFirst({ where: eq(schema.contacts.id, convo.contactId) }),
  ]);
  if (!org || !ai || !contact) return { outcome: "skipped", reason: "missing org/ai/contact" };
  if (!ai.enabled) return { outcome: "skipped", reason: "assistant disabled" };
  if (contact.smsOptOutAt) return { outcome: "skipped", reason: "opted out" };
  const ctx = systemContext(org.id, org.isDemo, `ai:${conversationId}`);

  const convoService = await import("@/services/conversation.service");
  const billing = await import("@/services/billing.service");

  // ---- guards ------------------------------------------------------------------------------
  const recentInbound = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.messages)
    .where(and(eq(schema.messages.conversationId, convo.id), eq(schema.messages.direction, "INBOUND"), gte(schema.messages.createdAt, new Date(Date.now() - 60_000))));
  if ((recentInbound[0]?.n ?? 0) > CUSTOMER_FLOOD_LIMIT) {
    await record(org.id, convo.id, "blocked", 0, 0, 0, "flood");
    return { outcome: "blocked", reason: "customer flood" };
  }
  if (convo.aiTurns >= ai.maxAiTurns) {
    await handoff(convo.id, org.id, "Conversation reached the assistant turn limit", "normal", ctx);
    await record(org.id, convo.id, "handoff", 0, 0, 0, "turn cap");
    return { outcome: "handoff", reason: "turn cap" };
  }
  const rl = await rateLimit(`ai:org:${org.id}`, RULES.aiPerOrg);
  if (!rl.allowed) return { outcome: "blocked", reason: "org rate limit" };
  try {
    await billing.assertWithinLimit(org.id, "AI_TOKENS");
    if (convo.aiTurns === 0) await billing.assertWithinLimit(org.id, "AI_CONVERSATION");
  } catch (err) {
    await handoff(convo.id, org.id, "Assistant paused: plan AI limit reached", "normal", ctx);
    const { notifyOrganization } = await import("@/services/notification.service");
    await notifyOrganization(org.id, { type: "BILLING", title: "Assistant paused — AI limit reached", body: "Your plan's monthly AI allowance is used up. Conversations now route to your team. Upgrade to resume.", href: "/app/settings/billing", roles: ["OWNER", "ADMIN"], dedupeKey: `ai-limit:${new Date().toISOString().slice(0, 7)}` });
    await record(org.id, convo.id, "blocked", 0, 0, 0, "plan limit");
    return { outcome: "blocked", reason: err instanceof Error ? err.message : "plan limit" };
  }

  // ---- context -----------------------------------------------------------------------------
  const history = await db.query.messages.findMany({ where: eq(schema.messages.conversationId, convo.id), orderBy: [desc(schema.messages.createdAt)], limit: MAX_HISTORY });
  history.reverse();
  const lastCustomer = [...history].reverse().find((m) => m.direction === "INBOUND");
  if (!lastCustomer) return { outcome: "skipped", reason: "no customer message" };
  // Never reply to our own message twice: if the latest message is already ours, stop.
  if (history[history.length - 1]?.direction === "OUTBOUND" && !(history[history.length - 1].metadata as Record<string, unknown> | null)?.internalNote) {
    return { outcome: "skipped", reason: "already replied" };
  }

  const injection = detectPromptInjection(lastCustomer.body);
  if (injection.suspicious) {
    await db.insert(schema.securityEvents).values({ severity: "WARN", type: "prompt_injection_attempt", organizationId: org.id, details: { conversationId: convo.id, pattern: injection.pattern } });
  }

  const lead = convo.leadId ? ((await db.query.leads.findFirst({ where: eq(schema.leads.id, convo.leadId) })) ?? null) : null;
  const knowledge = await db.query.knowledgeEntries.findMany({ where: and(eq(schema.knowledgeEntries.organizationId, org.id), eq(schema.knowledgeEntries.enabled, true)), orderBy: [asc(schema.knowledgeEntries.sortOrder)] });
  const businessNumber = convo.phoneNumberId ? await db.query.phoneNumbers.findFirst({ where: eq(schema.phoneNumbers.id, convo.phoneNumberId), columns: { e164: true } }) : null;
  const docs = await db.query.knowledgeDocuments.findMany({ where: and(eq(schema.knowledgeDocuments.organizationId, org.id), eq(schema.knowledgeDocuments.status, "READY")), columns: { chunks: true } });
  const documentSnippets = docs.flatMap((d) => d.chunks.slice(0, 3)).slice(0, 6);

  const system = buildSystemPrompt({ org, ai, knowledge, lead, contact, businessPhone: businessNumber?.e164 ?? null, documentSnippets });
  const messages: Anthropic.MessageParam[] = [];
  for (const m of history) {
    if ((m.metadata as Record<string, unknown> | null)?.internalNote) continue;
    if (m.direction === "INBOUND") messages.push({ role: "user", content: wrapUntrusted(m.body) });
    else messages.push({ role: "assistant", content: m.body });
  }
  if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: "<customer_message>\n(conversation opened after a missed call)\n</customer_message>" });
  // The API requires the transcript to end with a user turn.
  if (messages[messages.length - 1]?.role !== "user") messages.push({ role: "user", content: wrapUntrusted(lastCustomer.body) });

  const provider = getAIProvider({ isDemo: org.isDemo });
  const pricing = knowledge.filter((k) => k.type === "PRICING");
  const toolCtx: ToolContext = { ctx, conversationId: convo.id, leadId: convo.leadId, contactId: contact.id, org, ai, outcome: { handoff: null, notInterested: false, appointmentRequested: false, qualified: false, proposedSlots: [] } };
  const simulation: SimulationHints = {
    lastCustomerMessage: lastCustomer.body,
    collected: lead?.details ?? {},
    qualificationQuestions: ai.qualificationQuestions,
    pricingEntries: pricing.map((p) => ({ title: p.title, content: p.content, priceMinCents: p.priceMinCents, priceMaxCents: p.priceMaxCents })),
    businessName: org.name,
    agentName: ai.agentName,
    emergencyAvailable: org.emergencyAvailable,
    turn: convo.aiTurns + 1,
    toolResultsSoFar: [],
  };

  // ---- generation loop ---------------------------------------------------------------------
  const started = Date.now();
  let inputTokens = 0;
  let outputTokens = 0;
  let toolCalls = 0;
  let finalText = "";
  let model: string = provider.name;
  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const res = await provider.generate({ system, messages, tools: TOOL_DEFINITIONS, maxTokens: MAX_TOKENS, simulation });
      inputTokens += res.usage.inputTokens;
      outputTokens += res.usage.outputTokens;
      model = res.model;
      const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join(" ").trim();
      const toolUses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (res.stopReason === "refusal") {
        toolCtx.outcome.handoff = { reason: "Assistant declined to answer", urgency: "normal" };
        break;
      }
      if (!toolUses.length || round === MAX_TOOL_ROUNDS) {
        finalText = text;
        break;
      }
      messages.push({ role: "assistant", content: res.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const tu of toolUses) {
        toolCalls++;
        const out = await executeTool(tu.name, tu.input, toolCtx);
        simulation.toolResultsSoFar.push(out);
        if (tu.name === "propose_appointment_slots") simulation.toolResultsSoFar.push(`FRIENDLY_SLOTS=${toolCtx.outcome.proposedSlots.map((s) => new Date(s).toLocaleString("en-US", { timeZone: org.timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })).join(" | ")}`);
        if (tu.name === "request_human_handoff") simulation.toolResultsSoFar.push("handoff");
        if (tu.name === "update_lead_details") Object.assign(simulation.collected, tu.input as Record<string, string>);
        results.push({ type: "tool_result", tool_use_id: tu.id, content: out });
      }
      messages.push({ role: "user", content: results });
      if (text) finalText = text; // keep any interim text as a fallback
    }
  } catch (err) {
    captureException(err, { conversationId: convo.id, organizationId: org.id, provider: provider.name });
    await handoff(convo.id, org.id, "Assistant error — a person should take over", "normal", ctx);
    await record(org.id, convo.id, "error", inputTokens, outputTokens, toolCalls, undefined, model, Date.now() - started);
    return { outcome: "error", reason: err instanceof Error ? err.message : "unknown" };
  }

  await billing.incrementUsage(org.id, "AI_TOKENS", inputTokens + outputTokens);
  if (convo.aiTurns === 0) await billing.incrementUsage(org.id, "AI_CONVERSATION", 1);

  // ---- output validation & send --------------------------------------------------------------
  const check = validateReply(finalText, {
    allowedPriceRanges: pricing.filter((p) => p.priceMinCents != null && p.priceMaxCents != null).map((p) => ({ minCents: p.priceMinCents!, maxCents: p.priceMaxCents! })),
    allowedUrls: ai.allowedUrls,
    businessPhone: businessNumber?.e164 ?? null,
    pricingGuidanceProvided: pricing.length > 0 || Boolean(ai.pricingGuidance),
    appointmentConfirmedByTool: toolCtx.outcome.appointmentRequested,
  });
  if (check.violations.length) logger.warn({ conversationId: convo.id, violations: check.violations }, "ai reply guardrail");

  let outcome: AgentOutcome = "replied";
  let replyText = check.text;
  if (!check.ok) {
    // Replace a non-compliant reply with a safe fallback and hand off.
    replyText = `Thanks for the details — I want to make sure you get accurate information, so someone from ${org.name} will follow up with you shortly.`;
    toolCtx.outcome.handoff = toolCtx.outcome.handoff ?? { reason: `Reply blocked by guardrails: ${check.violations.join(", ")}`, urgency: "normal" };
    outcome = "blocked";
  }

  if (replyText) {
    await convoService.sendMessage(ctx, { conversationId: convo.id, body: replyText, sender: "AI", sourceKey: opts.triggerMessageId ? `ai-reply:${opts.triggerMessageId}` : undefined, automated: false, metadata: { model, toolCalls } });
  }
  await db.update(schema.conversations).set({ aiTurns: convo.aiTurns + 1, updatedAt: new Date() }).where(eq(schema.conversations.id, convo.id));

  if (toolCtx.outcome.handoff) {
    await handoff(convo.id, org.id, toolCtx.outcome.handoff.reason, toolCtx.outcome.handoff.urgency, ctx);
    outcome = outcome === "blocked" ? "blocked" : "handoff";
  }
  if (toolCtx.outcome.notInterested) {
    await db.update(schema.conversations).set({ status: "RESOLVED", resolvedAt: new Date() }).where(eq(schema.conversations.id, convo.id));
    await convoService.cancelPendingFollowUps(db, { conversationId: convo.id }, "not interested");
  }
  await record(org.id, convo.id, outcome, inputTokens, outputTokens, toolCalls, undefined, model, Date.now() - started);
  return { outcome };
}

async function handoff(conversationId: string, organizationId: string, reason: string, urgency: "normal" | "urgent", ctx: ReturnType<typeof systemContext>) {
  const db = await getDb();
  const [row] = await db.update(schema.conversations).set({ handler: "HUMAN", status: "NEEDS_HUMAN", handoffReason: reason, updatedAt: new Date() }).where(eq(schema.conversations.id, conversationId)).returning();
  const { notifyOrganization } = await import("@/services/notification.service");
  const { addActivity } = await import("@/services/lead.service");
  const contact = row ? await db.query.contacts.findFirst({ where: eq(schema.contacts.id, row.contactId), columns: { firstName: true, lastName: true, phoneE164: true } }) : null;
  const who = contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") || contact.phoneE164 : "A customer";
  await notifyOrganization(organizationId, {
    type: "HUMAN_NEEDED",
    title: urgency === "urgent" ? `URGENT: ${who} needs a person now` : `${who} needs a person`,
    body: reason,
    href: `/app/conversations/${conversationId}`,
    roles: ["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"],
    dedupeKey: `handoff:${conversationId}:${Date.now() / 60000 | 0}`,
  });
  if (row?.leadId) {
    await addActivity(db, { ...ctx, actorLabel: "Assistant" }, row.leadId, "AI_HANDOFF", `Handed off to a human: ${reason}`);
    if (urgency === "urgent") await db.update(schema.leads).set({ priority: "URGENT", isEmergency: true, updatedAt: new Date() }).where(eq(schema.leads.id, row.leadId));
  }
}

async function record(organizationId: string, conversationId: string, outcome: string, inputTokens: number, outputTokens: number, toolCalls: number, note?: string, model = "n/a", latencyMs?: number) {
  const db = await getDb();
  await db.insert(schema.aiUsageRecords).values({ organizationId, conversationId, provider: model === "simulated" ? "simulated" : "anthropic", model, inputTokens, outputTokens, toolCalls, latencyMs: latencyMs ?? null, outcome: note ? `${outcome}:${note}` : outcome });
}
