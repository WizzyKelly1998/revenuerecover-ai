import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { audit } from "@/lib/audit";
import { decrypt, encrypt, randomToken } from "@/lib/crypto";
import { env, integrationStatus } from "@/lib/env";
import { badRequest, notFound, planLimit } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { logger } from "@/lib/observability/logger";
import { getTelephonyProvider, webhookBaseUrl } from "@/lib/providers/messaging";
import { normalizePhone } from "@/lib/phone";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";
import { getPlanLimits } from "./billing.service";
import { createApiKey } from "@/lib/auth/api-keys";

// ---------------------------------------------------------------------------------------------
// Platform-level integration status (what is configured in env) + tenant-level integrations
// ---------------------------------------------------------------------------------------------

export async function getIntegrationsOverview(ctx: TenantContext) {
  requirePermission(ctx, "integrations:read");
  const db = await getDb();
  const platform = integrationStatus();
  const [numbers, integrations, keys] = await Promise.all([
    db.query.phoneNumbers.findMany({ where: eq(schema.phoneNumbers.organizationId, ctx.organizationId), orderBy: [asc(schema.phoneNumbers.createdAt)] }),
    db.query.integrations.findMany({ where: eq(schema.integrations.organizationId, ctx.organizationId), orderBy: [asc(schema.integrations.createdAt)] }),
    db.query.apiKeys.findMany({ where: eq(schema.apiKeys.organizationId, ctx.organizationId), columns: { id: true, name: true, prefix: true, scopes: true, lastUsedAt: true, revokedAt: true, createdAt: true }, orderBy: [asc(schema.apiKeys.createdAt)] }),
  ]);
  return {
    platform: {
      messaging: { provider: platform.messaging.provider, configured: platform.messaging.configured, demoMode: ctx.isDemo },
      ai: platform.ai,
      email: platform.email,
      billing: { configured: platform.billing.configured },
    },
    phoneNumbers: numbers.map((n) => ({ id: n.id, e164: n.e164, friendlyName: n.friendlyName, provider: n.provider, status: n.status, forwardingPhone: n.forwardingPhone, ringTimeoutSeconds: n.ringTimeoutSeconds, smsEnabled: n.smsEnabled, voiceEnabled: n.voiceEnabled, a2pStatus: n.a2pStatus })),
    integrations: integrations.map((i) => ({ id: i.id, kind: i.kind, name: i.name, status: i.status, config: i.config, secretLast4: i.secretLast4, lastError: i.lastError, lastSuccessAt: i.lastSuccessAt, createdAt: i.createdAt })),
    apiKeys: keys,
    // Connectors we intentionally do not fake. Each needs partner credentials the operator must obtain.
    availableConnectors: [
      { key: "servicetitan", name: "ServiceTitan", status: "COMING_SOON", note: "Requires ServiceTitan developer partner credentials. Use outbound webhooks or the API in the meantime." },
      { key: "housecallpro", name: "Housecall Pro", status: "COMING_SOON", note: "Requires a Housecall Pro API partnership." },
      { key: "jobber", name: "Jobber", status: "COMING_SOON", note: "Requires a Jobber developer app approval." },
      { key: "zapier", name: "Zapier / Make", status: "AVAILABLE", note: "Use an outbound webhook plus an API key." },
      { key: "google-calendar", name: "Google Calendar", status: "COMING_SOON", note: "Appointments currently live in the built-in calendar." },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Phone numbers
// ---------------------------------------------------------------------------------------------

export async function listProviderNumbers(ctx: TenantContext) {
  requirePermission(ctx, "integrations:manage");
  const platform = integrationStatus();
  if (ctx.isDemo || !platform.messaging.configured || platform.messaging.provider !== "twilio") return { configured: false, numbers: [] as Array<{ e164: string; sid: string; friendlyName: string; smsEnabled: boolean; voiceEnabled: boolean; claimedByOther: boolean }> };
  const provider = getTelephonyProvider({ isDemo: false });
  const numbers = await provider.listOwnedNumbers();
  const db = await getDb();
  const claimed = await db.query.phoneNumbers.findMany({ columns: { e164: true, organizationId: true } });
  return {
    configured: true,
    numbers: numbers.map((n) => ({ ...n, claimedByOther: claimed.some((c) => c.e164 === n.e164 && c.organizationId !== ctx.organizationId) })),
  };
}

/** Attach a provider-owned number to this organization and point its webhooks at us. */
export async function connectPhoneNumber(ctx: TenantContext, input: { e164: string; providerSid?: string; forwardingPhone: string; friendlyName?: string; ringTimeoutSeconds?: number }) {
  requirePermission(ctx, "integrations:manage");
  const e164 = normalizePhone(input.e164);
  const forwarding = normalizePhone(input.forwardingPhone);
  if (!e164 || !forwarding) throw badRequest("Enter valid U.S. phone numbers");
  if (e164 === forwarding) throw badRequest("The forwarding phone must be different from the business number");
  const db = await getDb();
  const limits = await getPlanLimits(ctx.organizationId);
  const existing = await db.query.phoneNumbers.findMany({ where: eq(schema.phoneNumbers.organizationId, ctx.organizationId) });
  if (existing.length >= limits.phoneNumbers) throw planLimit(`Your plan allows ${limits.phoneNumbers} business number${limits.phoneNumbers === 1 ? "" : "s"}.`);
  const taken = await db.query.phoneNumbers.findFirst({ where: eq(schema.phoneNumbers.e164, e164) });
  if (taken && taken.organizationId !== ctx.organizationId) throw badRequest("That number is already connected to another account");

  const platform = integrationStatus();
  const providerName: "TWILIO" | "SIMULATED" = ctx.isDemo || platform.messaging.provider !== "twilio" || !platform.messaging.configured ? "SIMULATED" : "TWILIO";
  let status: (typeof schema.phoneNumberStatus.enumValues)[number] = "ACTIVE";
  if (providerName === "TWILIO") {
    const provider = getTelephonyProvider({ isDemo: false });
    const owned = await provider.listOwnedNumbers();
    const match = owned.find((n) => n.e164 === e164);
    if (!match) throw badRequest("That number is not in your Twilio account. Buy it in the Twilio console first (see docs/TWILIO.md).");
    const base = webhookBaseUrl();
    await provider.configureNumberWebhooks({ sid: match.sid, voiceUrl: `${base}/api/webhooks/twilio/voice`, smsUrl: `${base}/api/webhooks/twilio/sms`, statusCallbackUrl: `${base}/api/webhooks/twilio/voice-status` });
    input.providerSid = match.sid;
    status = "ACTIVE";
  }
  const [row] = await db
    .insert(schema.phoneNumbers)
    .values({ organizationId: ctx.organizationId, e164, friendlyName: input.friendlyName, provider: providerName, providerSid: input.providerSid, status, forwardingPhone: forwarding, ringTimeoutSeconds: input.ringTimeoutSeconds ?? 20 })
    .onConflictDoUpdate({ target: schema.phoneNumbers.e164, set: { forwardingPhone: forwarding, friendlyName: input.friendlyName, ringTimeoutSeconds: input.ringTimeoutSeconds ?? 20, status, updatedAt: new Date() } })
    .returning();
  await db.update(schema.organizations).set({ forwardingPhone: forwarding, updatedAt: new Date() }).where(and(eq(schema.organizations.id, ctx.organizationId)));
  await audit(ctx, "phone.updated", { resourceType: "phone_number", resourceId: row.id, metadata: { e164, provider: providerName } });
  return row;
}

export async function updatePhoneNumber(ctx: TenantContext, id: string, input: { forwardingPhone?: string; friendlyName?: string | null; ringTimeoutSeconds?: number; smsEnabled?: boolean; voiceEnabled?: boolean }) {
  requirePermission(ctx, "integrations:manage");
  const db = await getDb();
  const patch: Partial<typeof schema.phoneNumbers.$inferInsert> = { updatedAt: new Date() };
  if (input.forwardingPhone !== undefined) {
    const f = normalizePhone(input.forwardingPhone);
    if (!f) throw badRequest("Enter a valid forwarding phone");
    patch.forwardingPhone = f;
  }
  if (input.friendlyName !== undefined) patch.friendlyName = input.friendlyName;
  if (input.ringTimeoutSeconds !== undefined) patch.ringTimeoutSeconds = Math.max(5, Math.min(60, input.ringTimeoutSeconds));
  if (input.smsEnabled !== undefined) patch.smsEnabled = input.smsEnabled;
  if (input.voiceEnabled !== undefined) patch.voiceEnabled = input.voiceEnabled;
  const [row] = await db.update(schema.phoneNumbers).set(patch).where(and(eq(schema.phoneNumbers.id, id), eq(schema.phoneNumbers.organizationId, ctx.organizationId))).returning();
  if (!row) throw notFound("Phone number not found");
  await audit(ctx, "phone.updated", { resourceType: "phone_number", resourceId: row.id, metadata: { fields: Object.keys(input) } });
  return row;
}

export async function releasePhoneNumber(ctx: TenantContext, id: string) {
  requirePermission(ctx, "integrations:manage");
  const db = await getDb();
  const rows = await db.delete(schema.phoneNumbers).where(and(eq(schema.phoneNumbers.id, id), eq(schema.phoneNumbers.organizationId, ctx.organizationId))).returning({ id: schema.phoneNumbers.id, e164: schema.phoneNumbers.e164 });
  if (!rows.length) throw notFound("Phone number not found");
  await audit(ctx, "phone.updated", { resourceType: "phone_number", resourceId: rows[0].id, metadata: { released: rows[0].e164 } });
}

// ---------------------------------------------------------------------------------------------
// Outbound webhooks (SSRF-safe)
// ---------------------------------------------------------------------------------------------

export const WEBHOOK_EVENTS = ["lead.created", "lead.qualified", "lead.status_changed", "conversation.needs_human", "appointment.requested", "appointment.confirmed", "estimate.accepted", "call.missed"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) return ip === "::1" || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80") || ip.startsWith("::ffff:127.") || ip.startsWith("::ffff:10.") || ip.startsWith("::ffff:192.168.");
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224;
}

export async function validateWebhookUrl(url: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw badRequest("Enter a valid URL");
  }
  if (u.protocol !== "https:" && !(env().NODE_ENV !== "production" && u.protocol === "http:")) throw badRequest("Webhook URLs must use https://");
  if (u.username || u.password) throw badRequest("Credentials in the URL are not allowed");
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw badRequest("Local hosts are not allowed");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host.replace(/^\[|\]$/g, ""))) throw badRequest("Private network addresses are not allowed");
  } else if (env().NODE_ENV === "production") {
    try {
      const addrs = await lookup(host, { all: true });
      if (addrs.some((a) => isPrivateIp(a.address))) throw badRequest("That host resolves to a private network address");
    } catch (err) {
      if (err instanceof Error && "code" in err && (err as { code: string }).code === "BAD_REQUEST") throw err;
      throw badRequest("Could not resolve that host");
    }
  }
  return u;
}

export async function createOutboundWebhook(ctx: TenantContext, input: { name: string; url: string; events: WebhookEvent[] }) {
  requirePermission(ctx, "integrations:manage");
  const limits = await getPlanLimits(ctx.organizationId);
  if (!limits.apiAccess) throw planLimit("Webhooks and API access are available on the Business and Pro plans.");
  await validateWebhookUrl(input.url);
  const db = await getDb();
  const secret = `whsec_${randomToken(24)}`;
  const [row] = await db
    .insert(schema.integrations)
    .values({ organizationId: ctx.organizationId, kind: "OUTBOUND_WEBHOOK", name: input.name.trim(), status: "ACTIVE", config: { url: input.url, events: input.events }, encryptedSecret: encrypt(secret), secretLast4: secret.slice(-4) })
    .returning();
  await audit(ctx, "integration.created", { resourceType: "integration", resourceId: row.id, metadata: { kind: "OUTBOUND_WEBHOOK" } });
  // The signing secret is shown exactly once.
  return { integration: row, secret };
}

export async function updateIntegration(ctx: TenantContext, id: string, input: { name?: string; url?: string; events?: WebhookEvent[]; status?: "ACTIVE" | "DISABLED" }) {
  requirePermission(ctx, "integrations:manage");
  const db = await getDb();
  const existing = await db.query.integrations.findFirst({ where: and(eq(schema.integrations.id, id), eq(schema.integrations.organizationId, ctx.organizationId)) });
  if (!existing) throw notFound("Integration not found");
  if (input.url) await validateWebhookUrl(input.url);
  const config = { ...existing.config, ...(input.url ? { url: input.url } : {}), ...(input.events ? { events: input.events } : {}) };
  const [row] = await db.update(schema.integrations).set({ name: input.name ?? existing.name, config, status: input.status ?? existing.status, updatedAt: new Date() }).where(eq(schema.integrations.id, id)).returning();
  await audit(ctx, "integration.updated", { resourceType: "integration", resourceId: id, metadata: { fields: Object.keys(input) } });
  return row;
}

export async function deleteIntegration(ctx: TenantContext, id: string) {
  requirePermission(ctx, "integrations:manage");
  const db = await getDb();
  const rows = await db.delete(schema.integrations).where(and(eq(schema.integrations.id, id), eq(schema.integrations.organizationId, ctx.organizationId))).returning({ id: schema.integrations.id });
  if (!rows.length) throw notFound("Integration not found");
  await audit(ctx, "integration.deleted", { resourceType: "integration", resourceId: id });
}

/** Fan out an event to every active webhook subscribed to it. Called from services after commits. */
export async function emitWebhookEvent(organizationId: string, event: WebhookEvent, data: Record<string, unknown>, dedupe: string) {
  const db = await getDb();
  const hooks = await db.query.integrations.findMany({ where: and(eq(schema.integrations.organizationId, organizationId), eq(schema.integrations.kind, "OUTBOUND_WEBHOOK"), eq(schema.integrations.status, "ACTIVE")) });
  for (const h of hooks) {
    const events = (h.config.events as string[] | undefined) ?? [];
    if (!events.includes(event)) continue;
    await enqueue({ type: "webhook.outbound", organizationId, idempotencyKey: `wh:${h.id}:${dedupe}`, payload: { integrationId: h.id, event, data }, maxAttempts: 5, timeoutMs: 15_000 });
  }
}

export async function deliverOutboundWebhook(payload: { integrationId: string; event: string; data: Record<string, unknown> }) {
  const db = await getDb();
  const hook = await db.query.integrations.findFirst({ where: eq(schema.integrations.id, payload.integrationId) });
  if (!hook || hook.status !== "ACTIVE" || !hook.encryptedSecret) return;
  const url = await validateWebhookUrl(String(hook.config.url));
  const body = JSON.stringify({ id: randomToken(12), event: payload.event, createdAt: new Date().toISOString(), data: payload.data });
  const ts = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", decrypt(hook.encryptedSecret)).update(`${ts}.${body}`).digest("hex");
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 10_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "RevenueRecover-Webhooks/1.0", "x-rr-signature": `t=${ts},v1=${signature}`, "x-rr-event": payload.event },
      body,
      redirect: "manual",
      signal: ac.signal,
    });
    if (res.status >= 300) throw new Error(`endpoint returned ${res.status}`);
    await db.update(schema.integrations).set({ lastSuccessAt: new Date(), lastError: null }).where(eq(schema.integrations.id, hook.id));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "delivery failed";
    await db.update(schema.integrations).set({ lastError: msg.slice(0, 300) }).where(eq(schema.integrations.id, hook.id));
    logger.warn({ integrationId: hook.id, msg }, "outbound webhook failed");
    throw err;
  } finally {
    clearTimeout(t);
  }
}

// ---------------------------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------------------------

export async function issueApiKey(ctx: TenantContext, name: string) {
  requirePermission(ctx, "apikeys:manage");
  const limits = await getPlanLimits(ctx.organizationId);
  if (!limits.apiAccess) throw planLimit("API access is available on the Business and Pro plans.");
  const { plaintext, key } = await createApiKey({ organizationId: ctx.organizationId, name: name.trim(), createdByUserId: ctx.userId });
  await audit(ctx, "apikey.created", { resourceType: "api_key", resourceId: key.id });
  return { plaintext, key: { id: key.id, name: key.name, prefix: key.prefix, createdAt: key.createdAt } };
}

export async function revokeApiKey(ctx: TenantContext, id: string) {
  requirePermission(ctx, "apikeys:manage");
  const db = await getDb();
  const rows = await db.update(schema.apiKeys).set({ revokedAt: new Date() }).where(and(eq(schema.apiKeys.id, id), eq(schema.apiKeys.organizationId, ctx.organizationId))).returning({ id: schema.apiKeys.id });
  if (!rows.length) throw notFound("API key not found");
  await audit(ctx, "apikey.revoked", { resourceType: "api_key", resourceId: id });
}
