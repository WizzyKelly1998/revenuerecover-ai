import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { badRequest } from "@/lib/errors";
import { recordCallOutcome, recordInboundCallStart } from "@/services/call.service";
import { handleInboundSms } from "@/services/conversation.service";
import type { TenantContext } from "@/lib/tenancy/context";

/**
 * Demo simulator: replays realistic customer scenarios against a demo organization through the
 * same code paths real webhooks use — but always via the simulated provider (the org's `isDemo`
 * flag makes any other provider impossible). Nothing here can reach Twilio.
 */

export const DEMO_SCENARIOS = {
  missed_call: {
    label: "Missed call → text-back → qualified → appointment",
    steps: [
      { kind: "call", from: "+15125550142" },
      { kind: "sms", from: "+15125550142", body: "Hi, my AC stopped blowing cold air this morning" },
      { kind: "sms", from: "+15125550142", body: "4412 Oak Hollow Dr, Austin 78731" },
      { kind: "sms", from: "+15125550142", body: "Today if possible, it is 98 out" },
      { kind: "sms", from: "+15125550142", body: "Yes the first one works" },
    ],
  },
  emergency: {
    label: "Emergency escalation to a human",
    steps: [
      { kind: "call", from: "+17375550188" },
      { kind: "sms", from: "+17375550188", body: "There is water flooding my basement from the water heater" },
    ],
  },
  pricing_question: {
    label: "Pricing question answered from the knowledge base",
    steps: [
      { kind: "sms", from: "+15125550177", body: "How much do you charge for a diagnostic visit?" },
      { kind: "sms", from: "+15125550177", body: "Ok, 1810 Barton Springs Rd" },
    ],
  },
  not_interested: {
    label: "Caller who already hired someone",
    steps: [
      { kind: "call", from: "+15125550199" },
      { kind: "sms", from: "+15125550199", body: "No thanks, we already found someone" },
    ],
  },
  opt_out: {
    label: "STOP keyword handling",
    steps: [
      { kind: "call", from: "+15125550111" },
      { kind: "sms", from: "+15125550111", body: "STOP" },
    ],
  },
} as const;

export type DemoScenario = keyof typeof DEMO_SCENARIOS;

export async function runDemoScenario(payload: { organizationId: string; scenario: string }) {
  const scenario = DEMO_SCENARIOS[payload.scenario as DemoScenario];
  if (!scenario) throw new Error(`unknown scenario ${payload.scenario}`);
  const db = await getDb();
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, payload.organizationId) });
  if (!org?.isDemo) throw new Error("scenarios only run against demo organizations");
  const number = await db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.organizationId, org.id), eq(schema.phoneNumbers.status, "ACTIVE")) });
  if (!number) throw new Error("demo organization has no active number");
  const { Worker } = await import("@/worker/runner");
  const worker = new Worker({ concurrency: 2, pollIntervalMs: 50 });

  for (const step of scenario.steps) {
    if (step.kind === "call") {
      const callSid = `SIMCA${randomUUID().replace(/-/g, "").slice(0, 28)}`;
      await recordInboundCallStart("simulated", { providerCallId: callSid, from: step.from, to: number.e164 });
      await recordCallOutcome("simulated", { providerCallId: callSid, from: step.from, to: number.e164, outcome: "MISSED", durationSeconds: null });
    } else {
      await handleInboundSms("simulated", { providerMessageId: `SIMSM${randomUUID().replace(/-/g, "").slice(0, 28)}`, from: step.from, to: number.e164, body: step.body, receivedAt: new Date(), numMedia: 0 });
    }
    // Let the worker process the recovery / AI reply before the next customer message.
    await worker.drain(20);
  }
}

/** Enqueue a scenario for a demo org (used by the demo UI). */
export async function startDemoScenario(ctx: TenantContext, scenario: string) {
  if (!ctx.isDemo) throw badRequest("Scenarios can only run in the demo workspace");
  if (!(scenario in DEMO_SCENARIOS)) throw badRequest("Unknown scenario");
  const { enqueue } = await import("@/lib/jobs/queue");
  return enqueue({ type: "demo.simulate", organizationId: ctx.organizationId, payload: { organizationId: ctx.organizationId, scenario }, maxAttempts: 1, timeoutMs: 120_000, priority: 5 });
}
