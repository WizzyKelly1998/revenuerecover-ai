import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { logger } from "@/lib/observability/logger";
import { captureException } from "@/lib/observability/errors";

/**
 * Idempotent webhook processing. `externalId` must be unique per provider per logical event
 * (Stripe event id; Twilio MessageSid + status, CallSid + stage).
 *
 * Returns `duplicate: true` when the event has already been recorded, in which case the caller
 * must respond 200 without side effects.
 */
export async function recordWebhookEvent(input: { provider: "twilio" | "stripe" | "simulated"; externalId: string; eventType: string; organizationId?: string | null; payload?: Record<string, unknown> }): Promise<{ id: string; duplicate: boolean }> {
  const db = await getDb();
  const rows = await db
    .insert(schema.webhookEvents)
    .values({ provider: input.provider, externalId: input.externalId, eventType: input.eventType, organizationId: input.organizationId ?? null, payload: input.payload, status: "RECEIVED" })
    .onConflictDoNothing({ target: [schema.webhookEvents.provider, schema.webhookEvents.externalId] })
    .returning({ id: schema.webhookEvents.id });
  if (rows.length) return { id: rows[0].id, duplicate: false };
  const existing = await db.query.webhookEvents.findFirst({ where: and(eq(schema.webhookEvents.provider, input.provider), eq(schema.webhookEvents.externalId, input.externalId)), columns: { id: true, status: true, attempts: true } });
  if (!existing) return { id: "", duplicate: true };
  // A FAILED event may be retried by the provider (or replayed from the admin UI): re-claim it.
  if (existing.status === "FAILED" && existing.attempts < 5) {
    await db.update(schema.webhookEvents).set({ status: "RECEIVED", attempts: existing.attempts + 1, error: null }).where(eq(schema.webhookEvents.id, existing.id));
    return { id: existing.id, duplicate: false };
  }
  return { id: existing.id, duplicate: true };
}

export async function markWebhookProcessed(id: string, organizationId?: string | null) {
  const db = await getDb();
  await db.update(schema.webhookEvents).set({ status: "PROCESSED", processedAt: new Date(), ...(organizationId ? { organizationId } : {}) }).where(eq(schema.webhookEvents.id, id));
}

export async function markWebhookIgnored(id: string, reason: string) {
  const db = await getDb();
  await db.update(schema.webhookEvents).set({ status: "IGNORED", error: reason, processedAt: new Date() }).where(eq(schema.webhookEvents.id, id));
}

export async function markWebhookFailed(id: string, err: unknown) {
  const db = await getDb();
  const message = err instanceof Error ? err.message : String(err);
  await db.update(schema.webhookEvents).set({ status: "FAILED", error: message.slice(0, 1000) }).where(eq(schema.webhookEvents.id, id));
  captureException(err, { webhookEventId: id });
}

/** Strip anything that should never be persisted from a webhook payload. */
export function sanitizePayload(params: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (/signature|token|secret|auth/i.test(k)) continue;
    if (k === "Body") {
      out.BodyLength = v.length;
      continue;
    }
    out[k] = v.length > 200 ? `${v.slice(0, 200)}…` : v;
  }
  return out;
}

export async function parseFormParams(req: Request): Promise<Record<string, string>> {
  const text = await req.text();
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(text)) params[k] = v;
  return params;
}

/** Log and record a forged webhook attempt without leaking why it failed. */
export async function recordForgery(provider: string, ip: string | null, detail: string) {
  const db = await getDb();
  logger.warn({ provider, ip, detail }, "webhook signature rejected");
  await db.insert(schema.securityEvents).values({ severity: "WARN", type: "webhook_signature_rejected", ipAddress: ip, details: { provider, detail } });
}
