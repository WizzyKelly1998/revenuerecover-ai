import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { withApi } from "@/lib/api/handler";
import { phoneSchema } from "@/lib/api/schemas";
import { badRequest } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { recordCallOutcome, recordInboundCallStart } from "@/services/call.service";
import { handleInboundSms } from "@/services/conversation.service";

/**
 * POST /api/v1/integrations/simulate — inject a simulated inbound call or text against one of this
 * business's SIMULATED numbers. Refused for Twilio-backed numbers, so it can never touch real
 * traffic. Used by the "Test the flow" button in Phone settings and by the E2E suite.
 */
const body = z.object({ kind: z.enum(["call", "sms"]), from: phoneSchema, to: phoneSchema.optional(), body: z.string().trim().min(1).max(1000).optional() });

export const POST = withApi({ permission: "integrations:manage", body }, async ({ tenant, body }) => {
  const ctx = tenant();
  const db = await getDb();
  const number = body.to
    ? await db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.organizationId, ctx.organizationId), eq(schema.phoneNumbers.e164, normalizePhone(body.to)!)) })
    : await db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.organizationId, ctx.organizationId), eq(schema.phoneNumbers.status, "ACTIVE")) });
  if (!number) throw badRequest("Connect a number first");
  if (number.provider !== "SIMULATED") throw badRequest("Simulation is only available for simulated numbers. Real numbers receive real calls.");
  const from = normalizePhone(body.from)!;
  if (body.kind === "call") {
    const sid = `SIMCA${randomUUID().replace(/-/g, "").slice(0, 28)}`;
    await recordInboundCallStart("simulated", { providerCallId: sid, from, to: number.e164 });
    const res = await recordCallOutcome("simulated", { providerCallId: sid, from, to: number.e164, outcome: "MISSED", durationSeconds: null });
    return { kind: "call", callId: res.callId, leadId: res.leadId };
  }
  if (!body.body) throw badRequest("Message body is required for sms");
  const res = await handleInboundSms("simulated", { providerMessageId: `SIMSM${randomUUID().replace(/-/g, "").slice(0, 28)}`, from, to: number.e164, body: body.body, receivedAt: new Date(), numMedia: 0 });
  return { kind: "sms", ...res };
});
