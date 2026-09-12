import { and, eq, lte } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { runAiReply } from "@/lib/ai/agent";
import { renderTemplate } from "@/lib/automation/template";
import type { JobRow, JobType } from "@/lib/jobs/queue";
import { enqueue } from "@/lib/jobs/queue";
import { logger } from "@/lib/observability/logger";
import { sendEmail } from "@/lib/providers/email";
import { notificationEmail } from "@/lib/providers/email/templates";
import { systemContext } from "@/lib/tenancy/context";
import { formatPrice } from "@/lib/billing/plans";
import { formatPhone } from "@/lib/phone";

export type Handler = (job: JobRow) => Promise<void>;

/** Errors marked non-retryable stop the job immediately (bad payload, deleted entity). */
export class NonRetryableError extends Error {
  readonly retryable = false;
}

async function orgCtx(organizationId: string, requestId: string) {
  const db = await getDb();
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, organizationId) });
  if (!org) throw new NonRetryableError(`organization ${organizationId} missing`);
  return { org, ctx: systemContext(org.id, org.isDemo, requestId) };
}

export const handlers: Record<JobType, Handler> = {
  "missed-call.recover": async (job) => {
    const { runMissedCallRecovery } = await import("@/services/call.service");
    await runMissedCallRecovery(job.payload as { callId: string; leadId: string; conversationId: string; contactId: string });
  },

  "conversation.ai-reply": async (job) => {
    const { conversationId, triggerMessageId } = job.payload as { conversationId: string; triggerMessageId?: string };
    const res = await runAiReply(conversationId, { triggerMessageId });
    logger.info({ jobId: job.id, conversationId, ...res }, "ai reply");
  },

  "sms.send": async (job) => {
    const { conversationId, body, sourceKey, automated } = job.payload as { conversationId: string; body: string; sourceKey?: string; automated?: boolean };
    if (!job.organizationId) throw new NonRetryableError("sms.send requires organizationId");
    const { ctx } = await orgCtx(job.organizationId, `job:${job.id}`);
    const { sendMessage } = await import("@/services/conversation.service");
    const res = await sendMessage(ctx, { conversationId, body, sender: "SYSTEM", sourceKey, automated: automated ?? true });
    if ("deferredUntil" in res) {
      await enqueue({ type: "sms.send", organizationId: job.organizationId, idempotencyKey: sourceKey ? `${sourceKey}:deferred:${res.deferredUntil.getTime()}` : undefined, runAt: res.deferredUntil, payload: job.payload });
    }
  },

  "followup.send": async (job) => {
    const { followUpId } = job.payload as { followUpId: string };
    const db = await getDb();
    const fu = await db.query.scheduledFollowUps.findFirst({ where: eq(schema.scheduledFollowUps.id, followUpId) });
    if (!fu || fu.status !== "PENDING") return;
    const { org, ctx } = await orgCtx(fu.organizationId, `followup:${fu.id}`);
    const [lead, estimate] = await Promise.all([
      fu.leadId ? db.query.leads.findFirst({ where: eq(schema.leads.id, fu.leadId) }) : null,
      fu.estimateId ? db.query.estimates.findFirst({ where: eq(schema.estimates.id, fu.estimateId) }) : null,
    ]);
    // Skip when the lead moved on.
    if (lead && ["WON", "LOST", "DO_NOT_CONTACT"].includes(lead.status)) {
      await db.update(schema.scheduledFollowUps).set({ status: "CANCELLED", cancelledReason: `lead ${lead.status.toLowerCase()}` }).where(eq(schema.scheduledFollowUps.id, fu.id));
      return;
    }
    if (estimate && !["SENT", "VIEWED"].includes(estimate.status)) {
      await db.update(schema.scheduledFollowUps).set({ status: "CANCELLED", cancelledReason: `estimate ${estimate.status.toLowerCase()}` }).where(eq(schema.scheduledFollowUps.id, fu.id));
      return;
    }
    if (!fu.conversationId) {
      await db.update(schema.scheduledFollowUps).set({ status: "FAILED", cancelledReason: "no conversation" }).where(eq(schema.scheduledFollowUps.id, fu.id));
      return;
    }
    const contact = lead ? await db.query.contacts.findFirst({ where: eq(schema.contacts.id, lead.contactId) }) : null;
    const body = renderTemplate(fu.template, {
      firstName: contact?.firstName ?? "",
      lastName: contact?.lastName ?? "",
      phone: contact ? formatPhone(contact.phoneE164) : "",
      businessName: org.name,
      serviceRequested: lead?.serviceRequested ?? "",
      estimateTitle: estimate?.title ?? "",
      estimateAmount: estimate ? formatPrice(estimate.amountCents) : "",
    });
    const { sendMessage } = await import("@/services/conversation.service");
    const res = await sendMessage(ctx, { conversationId: fu.conversationId, body, sender: "SYSTEM", sourceKey: `followup:${fu.id}`, automated: true });
    if ("deferredUntil" in res) {
      await db.update(schema.scheduledFollowUps).set({ runAt: res.deferredUntil }).where(eq(schema.scheduledFollowUps.id, fu.id));
      return;
    }
    if ("skipped" in res) {
      await db.update(schema.scheduledFollowUps).set({ status: "CANCELLED", cancelledReason: res.skipped }).where(eq(schema.scheduledFollowUps.id, fu.id));
      return;
    }
    await db.update(schema.scheduledFollowUps).set({ status: "SENT", sentAt: new Date() }).where(eq(schema.scheduledFollowUps.id, fu.id));
    if (estimate) await db.update(schema.estimates).set({ followUpsSent: estimate.followUpsSent + 1, lastFollowUpAt: new Date() }).where(eq(schema.estimates.id, estimate.id));
    if (lead) await db.update(schema.leads).set({ nextFollowUpAt: null }).where(eq(schema.leads.id, lead.id));
  },

  "notification.deliver": async (job) => {
    const { deliverNotification } = await import("@/services/notification.service");
    await deliverNotification(job.payload as Parameters<typeof deliverNotification>[0]);
  },

  "email.send": async (job) => {
    const { to, subject, body, href } = job.payload as { to: string; subject: string; body: string; href?: string };
    await sendEmail(notificationEmail(to, subject, body, href));
  },

  "automation.run": async (job) => {
    const { trigger, event } = job.payload as { trigger: Parameters<typeof import("@/lib/automation/engine").fireTrigger>[1]; event: Parameters<typeof import("@/lib/automation/engine").fireTrigger>[2] };
    if (!job.organizationId) throw new NonRetryableError("automation.run requires organizationId");
    const { ctx } = await orgCtx(job.organizationId, `job:${job.id}`);
    const { fireTrigger } = await import("@/lib/automation/engine");
    await fireTrigger(ctx, trigger, event);
  },

  // ---- scheduler-driven jobs ---------------------------------------------------------------
  "estimate.followups": async () => {
    const db = await getDb();
    const due = await db.query.scheduledFollowUps.findMany({ where: and(eq(schema.scheduledFollowUps.status, "PENDING"), lte(schema.scheduledFollowUps.runAt, new Date())), limit: 500 });
    for (const fu of due) {
      await enqueue({ type: "followup.send", organizationId: fu.organizationId, idempotencyKey: `followup:${fu.id}`, payload: { followUpId: fu.id }, maxAttempts: 3 });
    }
    const { expireEstimates } = await import("@/services/estimate.service");
    const expired = await expireEstimates();
    if (due.length || expired) logger.info({ due: due.length, expired }, "follow-up sweep");
  },

  "appointment.reminders": async () => {
    const { sendUpcomingReminders } = await import("@/services/appointment.service");
    const n = await sendUpcomingReminders();
    if (n) logger.info({ n }, "appointment reminders sent");
  },

  "appointment.detect-missed": async () => {
    const { detectMissedAppointments } = await import("@/services/appointment.service");
    const n = await detectMissedAppointments();
    if (n) logger.info({ n }, "no-shows detected");
  },

  "knowledge.process-document": async (job) => {
    const { processDocument } = await import("@/services/knowledge.service");
    await processDocument((job.payload as { documentId: string }).documentId);
  },

  "export.generate": async (job) => {
    const { generateExport } = await import("@/services/export.service");
    await generateExport(job.payload as { organizationId: string; userId: string; kind: "leads" | "conversations" | "full" });
  },

  "privacy.purge": async () => {
    const { runRetentionPurge } = await import("@/services/privacy.service");
    const res = await runRetentionPurge();
    logger.info(res, "retention purge");
  },

  "billing.expire-trials": async () => {
    const { expireLapsedTrials } = await import("@/services/billing.service");
    const n = await expireLapsedTrials();
    if (n) logger.info({ n }, "trials expired");
  },

  "webhook.outbound": async (job) => {
    const { deliverOutboundWebhook } = await import("@/services/integration.service");
    await deliverOutboundWebhook(job.payload as { integrationId: string; event: string; data: Record<string, unknown> });
  },

  "demo.simulate": async (job) => {
    const { runDemoScenario } = await import("@/lib/demo/simulator");
    await runDemoScenario(job.payload as { organizationId: string; scenario: string });
  },

  "maintenance.cleanup": async () => {
    const { runMaintenance } = await import("@/services/privacy.service");
    const res = await runMaintenance();
    logger.info(res, "maintenance");
  },
};
