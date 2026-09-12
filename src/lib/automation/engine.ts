import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AutomationAction, AutomationConditions } from "@/db/schema/automation";
import { captureException } from "@/lib/observability/errors";
import { logger } from "@/lib/observability/logger";
import type { TenantContext } from "@/lib/tenancy/context";
import { formatPrice } from "@/lib/billing/plans";
import { formatPhone } from "@/lib/phone";
import { isWithinBusinessHours } from "./quiet-hours";
import { renderTemplate, type TemplateVars } from "./template";

export type Trigger = (typeof schema.automationTrigger.enumValues)[number];

export interface TriggerEvent {
  /** Deterministic key per occurrence, e.g. `missed_call:<callId>`. */
  key: string;
  leadId?: string | null;
  conversationId?: string | null;
  contactId?: string | null;
  estimateId?: string | null;
  appointmentId?: string | null;
  extraVars?: TemplateVars;
}

type ExecLog = Array<{ at: string; step: string; ok: boolean; detail?: string }>;

/**
 * Runs every enabled automation for (org, trigger). Exactly-once per (automation, event key)
 * via the unique index on automation_executions. Errors in one automation never block others.
 */
export async function fireTrigger(ctx: TenantContext, trigger: Trigger, event: TriggerEvent): Promise<{ ran: number; skipped: number }> {
  const db = await getDb();
  const automations = await db.query.automations.findMany({
    where: and(eq(schema.automations.organizationId, ctx.organizationId), eq(schema.automations.trigger, trigger), eq(schema.automations.enabled, true)),
  });
  let ran = 0;
  let skipped = 0;
  for (const automation of automations) {
    const claimed = await db
      .insert(schema.automationExecutions)
      .values({ organizationId: ctx.organizationId, automationId: automation.id, triggerKey: event.key, leadId: event.leadId ?? null, conversationId: event.conversationId ?? null })
      .onConflictDoNothing({ target: [schema.automationExecutions.automationId, schema.automationExecutions.triggerKey] })
      .returning({ id: schema.automationExecutions.id });
    if (!claimed.length) {
      skipped++;
      continue;
    }
    const executionId = claimed[0].id;
    const log: ExecLog = [];
    try {
      const context = await loadContext(ctx, event);
      if (!conditionsPass(automation.conditions, context)) {
        log.push({ at: new Date().toISOString(), step: "conditions", ok: true, detail: "skipped: conditions not met" });
        await db.update(schema.automationExecutions).set({ status: "SKIPPED", log, finishedAt: new Date() }).where(eq(schema.automationExecutions.id, executionId));
        skipped++;
        continue;
      }
      for (const [i, action] of automation.actions.entries()) {
        try {
          const detail = await runAction(ctx, action, context, { executionId, eventKey: event.key, index: i });
          log.push({ at: new Date().toISOString(), step: action.type, ok: true, detail });
        } catch (err) {
          log.push({ at: new Date().toISOString(), step: action.type, ok: false, detail: err instanceof Error ? err.message : String(err) });
          captureException(err, { automationId: automation.id, action: action.type, organizationId: ctx.organizationId });
        }
      }
      const failed = log.some((l) => !l.ok);
      await db.update(schema.automationExecutions).set({ status: failed ? "FAILED" : "COMPLETED", log, finishedAt: new Date(), error: failed ? "one or more actions failed" : null }).where(eq(schema.automationExecutions.id, executionId));
      await db.update(schema.automations).set({ runCount: automation.runCount + 1, lastRunAt: new Date() }).where(eq(schema.automations.id, automation.id));
      ran++;
    } catch (err) {
      captureException(err, { automationId: automation.id, organizationId: ctx.organizationId });
      await db.update(schema.automationExecutions).set({ status: "FAILED", log, error: err instanceof Error ? err.message : String(err), finishedAt: new Date() }).where(eq(schema.automationExecutions.id, executionId));
    }
  }
  return { ran, skipped };
}

interface ActionContext {
  org: typeof schema.organizations.$inferSelect;
  lead: typeof schema.leads.$inferSelect | null;
  contact: typeof schema.contacts.$inferSelect | null;
  conversationId: string | null;
  estimate: typeof schema.estimates.$inferSelect | null;
  appointment: typeof schema.appointments.$inferSelect | null;
  vars: TemplateVars;
}

async function loadContext(ctx: TenantContext, event: TriggerEvent): Promise<ActionContext> {
  const db = await getDb();
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, ctx.organizationId) });
  if (!org) throw new Error("organization missing");
  const lead = event.leadId ? ((await db.query.leads.findFirst({ where: and(eq(schema.leads.id, event.leadId), eq(schema.leads.organizationId, ctx.organizationId)) })) ?? null) : null;
  const contactId = event.contactId ?? lead?.contactId ?? null;
  const contact = contactId ? ((await db.query.contacts.findFirst({ where: and(eq(schema.contacts.id, contactId), eq(schema.contacts.organizationId, ctx.organizationId)) })) ?? null) : null;
  const estimate = event.estimateId ? ((await db.query.estimates.findFirst({ where: and(eq(schema.estimates.id, event.estimateId), eq(schema.estimates.organizationId, ctx.organizationId)) })) ?? null) : null;
  const appointment = event.appointmentId ? ((await db.query.appointments.findFirst({ where: and(eq(schema.appointments.id, event.appointmentId), eq(schema.appointments.organizationId, ctx.organizationId)) })) ?? null) : null;
  const ai = await db.query.aiConfigurations.findFirst({ where: eq(schema.aiConfigurations.organizationId, ctx.organizationId), columns: { agentName: true } });
  const vars: TemplateVars = {
    firstName: contact?.firstName ?? "",
    lastName: contact?.lastName ?? "",
    phone: contact ? formatPhone(contact.phoneE164) : "",
    businessName: org.name,
    serviceRequested: lead?.serviceRequested ?? "",
    estimateTitle: estimate?.title ?? "",
    estimateAmount: estimate ? formatPrice(estimate.amountCents) : "",
    appointmentTime: appointment ? appointment.startsAt.toLocaleString("en-US", { timeZone: org.timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "",
    agentName: ai?.agentName ?? "Assistant",
    ...event.extraVars,
  };
  return { org, lead, contact, conversationId: event.conversationId ?? null, estimate, appointment, vars };
}

function conditionsPass(c: AutomationConditions, a: ActionContext): boolean {
  const now = new Date();
  if (c.onlyOutsideBusinessHours && isWithinBusinessHours(now, a.org.timezone, a.org.businessHours)) return false;
  if (c.onlyDuringBusinessHours && !isWithinBusinessHours(now, a.org.timezone, a.org.businessHours)) return false;
  if (c.leadSources?.length && a.lead && !c.leadSources.includes(a.lead.source)) return false;
  if (c.minEstimateCents && a.estimate && a.estimate.amountCents < c.minEstimateCents) return false;
  return true;
}

async function runAction(ctx: TenantContext, action: AutomationAction, a: ActionContext, meta: { executionId: string; eventKey: string; index: number }): Promise<string> {
  const db = await getDb();
  // Lazy imports avoid a circular dependency (services import the engine).
  const convo = await import("@/services/conversation.service");
  const notifications = await import("@/services/notification.service");

  switch (action.type) {
    case "SEND_SMS": {
      if (!a.contact) return "skipped: no contact";
      const conversationId = a.conversationId ?? (await ensureConversation(ctx, a));
      const body = renderTemplate(action.template, a.vars);
      const key = `auto:${meta.eventKey}:${meta.index}`;
      if (action.delayMinutes && action.delayMinutes > 0) {
        const { enqueue } = await import("@/lib/jobs/queue");
        await enqueue({ type: "sms.send", organizationId: ctx.organizationId, idempotencyKey: key, runAt: new Date(Date.now() + action.delayMinutes * 60_000), payload: { conversationId, body, sourceKey: key, automated: true } });
        return `scheduled in ${action.delayMinutes}m`;
      }
      const res = await convo.sendMessage(ctx, { conversationId, body, sender: "SYSTEM", sourceKey: key, automated: true });
      if ("deferredUntil" in res) {
        const { enqueue } = await import("@/lib/jobs/queue");
        await enqueue({ type: "sms.send", organizationId: ctx.organizationId, idempotencyKey: key, runAt: res.deferredUntil, payload: { conversationId, body, sourceKey: key, automated: true } });
        return `deferred to ${res.deferredUntil.toISOString()} (quiet hours)`;
      }
      if ("skipped" in res) return `skipped: ${res.skipped}`;
      return `sent message ${res.message.id}`;
    }
    case "START_AI": {
      if (!a.contact) return "skipped: no contact";
      const conversationId = a.conversationId ?? (await ensureConversation(ctx, a));
      await db.update(schema.conversations).set({ handler: "AI", status: "WAITING_CUSTOMER", updatedAt: new Date() }).where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.organizationId, ctx.organizationId)));
      return `assistant active on ${conversationId}`;
    }
    case "PAUSE_AI": {
      if (!a.conversationId) return "skipped: no conversation";
      await db.update(schema.conversations).set({ handler: "PAUSED", updatedAt: new Date() }).where(and(eq(schema.conversations.id, a.conversationId), eq(schema.conversations.organizationId, ctx.organizationId)));
      return "assistant paused";
    }
    case "NOTIFY_USER": {
      const n = await notifications.notifyOrganization(ctx.organizationId, {
        type: a.lead?.source === "MISSED_CALL" ? "MISSED_CALL" : "NEW_LEAD",
        title: renderTemplate(action.message, a.vars).slice(0, 120),
        body: a.lead ? `${a.vars.firstName || "Caller"} ${a.vars.lastName || ""} — ${a.vars.serviceRequested || "service not specified yet"}`.trim() : renderTemplate(action.message, a.vars),
        href: a.lead ? `/app/leads/${a.lead.id}` : a.conversationId ? `/app/conversations/${a.conversationId}` : "/app",
        userIds: action.userId ? [action.userId] : undefined,
        roles: action.roles,
        dedupeKey: `auto:${meta.eventKey}:${meta.index}`,
      });
      return `notified ${n} member(s)`;
    }
    case "ASSIGN_LEAD": {
      if (!a.lead) return "skipped: no lead";
      const m = await db.query.memberships.findFirst({ where: and(eq(schema.memberships.organizationId, ctx.organizationId), eq(schema.memberships.userId, action.userId)), columns: { id: true } });
      if (!m) return "skipped: assignee not in organization";
      await db.update(schema.leads).set({ assignedToUserId: action.userId, updatedAt: new Date() }).where(eq(schema.leads.id, a.lead.id));
      return `assigned to ${action.userId}`;
    }
    case "CREATE_TASK": {
      await db.insert(schema.tasks).values({
        organizationId: ctx.organizationId,
        leadId: a.lead?.id ?? null,
        assignedToUserId: action.assignToUserId ?? a.lead?.assignedToUserId ?? null,
        title: renderTemplate(action.title, a.vars).slice(0, 200),
        dueAt: action.dueInHours ? new Date(Date.now() + action.dueInHours * 3_600_000) : null,
      });
      return "task created";
    }
    case "SCHEDULE_FOLLOWUP": {
      if (!a.contact) return "skipped: no contact";
      const conversationId = a.conversationId ?? (await ensureConversation(ctx, a));
      const base = Date.now();
      const rows = action.days.map((d, i) => ({
        organizationId: ctx.organizationId,
        leadId: a.lead?.id ?? null,
        conversationId,
        estimateId: a.estimate?.id ?? null,
        automationExecutionId: meta.executionId,
        stepIndex: i,
        template: action.template,
        cancelOnReply: action.cancelOnReply,
        runAt: new Date(base + d * 86_400_000),
      }));
      if (rows.length) await db.insert(schema.scheduledFollowUps).values(rows);
      return `scheduled ${rows.length} follow-up(s): day ${action.days.join(", ")}`;
    }
    case "ESCALATE": {
      if (!a.conversationId) return "skipped: no conversation";
      await db.update(schema.conversations).set({ handler: "HUMAN", status: "NEEDS_HUMAN", handoffReason: action.reason, updatedAt: new Date() }).where(and(eq(schema.conversations.id, a.conversationId), eq(schema.conversations.organizationId, ctx.organizationId)));
      await notifications.notifyOrganization(ctx.organizationId, { type: "HUMAN_NEEDED", title: "Conversation needs a human", body: action.reason, href: `/app/conversations/${a.conversationId}`, roles: ["OWNER", "ADMIN", "MANAGER"], dedupeKey: `auto:${meta.eventKey}:${meta.index}` });
      return "escalated";
    }
    case "SEND_EMAIL": {
      if (!a.contact?.email) return "skipped: contact has no email";
      const { enqueue } = await import("@/lib/jobs/queue");
      await enqueue({
        type: "email.send",
        organizationId: ctx.organizationId,
        idempotencyKey: `auto:${meta.eventKey}:${meta.index}`,
        runAt: action.delayMinutes ? new Date(Date.now() + action.delayMinutes * 60_000) : undefined,
        payload: { to: a.contact.email, subject: renderTemplate(action.subject, a.vars), body: renderTemplate(action.template, a.vars) },
      });
      return "email queued";
    }
    default:
      logger.warn({ action }, "unknown automation action");
      return "unknown action";
  }
}

async function ensureConversation(ctx: TenantContext, a: ActionContext): Promise<string> {
  const convo = await import("@/services/conversation.service");
  const db = await getDb();
  const phone = await db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.organizationId, ctx.organizationId), eq(schema.phoneNumbers.status, "ACTIVE")) });
  const { conversation } = await convo.findOrCreateConversation(db, ctx, { contactId: a.contact!.id, leadId: a.lead?.id ?? null, phoneNumberId: phone?.id ?? null });
  a.conversationId = conversation.id;
  return conversation.id;
}
