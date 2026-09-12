import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { resetEnvCache } from "@/lib/env";
import { computeTwilioSignature } from "@/lib/providers/messaging/twilio";
import { POST as twilioWebhook } from "@/app/api/webhooks/twilio/[event]/route";
import { POST as stripeWebhook } from "@/app/api/webhooks/stripe/route";
import { call } from "../helpers/http";
import { createTenant } from "../helpers/factories";

const AUTH_TOKEN = "twilio-test-auth-token-0000000000";

function form(params: Record<string, string>) {
  return new URLSearchParams(params).toString();
}

function signed(event: string, params: Record<string, string>) {
  const url = `http://localhost:3000/api/webhooks/twilio/${event}`;
  return { rawBody: form(params), headers: { "x-twilio-signature": computeTwilioSignature(AUTH_TOKEN, url, params) } };
}

describe("Twilio webhooks", () => {
  beforeAll(() => {
    process.env.MESSAGING_PROVIDER = "twilio";
    process.env.TWILIO_ACCOUNT_SID = "ACtest";
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    resetEnvCache();
  });

  it("rejects unsigned, badly signed and tampered requests", async () => {
    const params = { CallSid: "CA100", From: "+15125550142", To: "+15125559999", DialCallStatus: "no-answer" };
    const none = await call(twilioWebhook, "/api/webhooks/twilio/voice-status", { rawBody: form(params), csrf: false, origin: null, params: { event: "voice-status" } });
    expect(none.status).toBe(403);
    const bad = await call(twilioWebhook, "/api/webhooks/twilio/voice-status", { rawBody: form(params), headers: { "x-twilio-signature": "nope" }, csrf: false, origin: null, params: { event: "voice-status" } });
    expect(bad.status).toBe(403);
    const good = signed("voice-status", params);
    const tampered = await call(twilioWebhook, "/api/webhooks/twilio/voice-status", { rawBody: form({ ...params, From: "+15125550000" }), headers: good.headers, csrf: false, origin: null, params: { event: "voice-status" } });
    expect(tampered.status).toBe(403);
    const db = await getDb();
    const events = await db.query.securityEvents.findMany({ where: eq(schema.securityEvents.type, "webhook_signature_rejected") });
    expect(events.length).toBeGreaterThanOrEqual(3);
  });

  it("accepts a valid signature, records the missed call once, and de-duplicates redelivery", async () => {
    const T = await createTenant({ withNumber: false });
    const db = await getDb();
    await db.insert(schema.phoneNumbers).values({ organizationId: T.org.id, e164: "+15125559999", provider: "TWILIO", status: "ACTIVE", forwardingPhone: "+15125550001" });
    const params = { CallSid: "CA200", From: "+15125550142", To: "+15125559999", DialCallStatus: "no-answer" };
    const req = signed("voice-status", params);
    const r1 = await call(twilioWebhook, "/api/webhooks/twilio/voice-status", { ...req, csrf: false, origin: null, params: { event: "voice-status" } });
    expect(r1.status).toBe(200);
    expect(r1.text).toContain("<Say");
    const r2 = await call(twilioWebhook, "/api/webhooks/twilio/voice-status", { ...req, csrf: false, origin: null, params: { event: "voice-status" } });
    expect(r2.status).toBe(200);
    const calls = await db.query.calls.findMany({ where: eq(schema.calls.organizationId, T.org.id) });
    expect(calls).toHaveLength(1);
    const jobs = await db.query.jobs.findMany({ where: eq(schema.jobs.type, "missed-call.recover") });
    expect(jobs.filter((j) => j.organizationId === T.org.id)).toHaveLength(1);
    const events = await db.query.webhookEvents.findMany({ where: eq(schema.webhookEvents.externalId, "call:CA200:dial") });
    expect(events).toHaveLength(1);
    expect(events[0].status).toBe("PROCESSED");
  });

  it("forwards inbound calls to the owner phone (the phone rings first)", async () => {
    const T = await createTenant({ withNumber: false });
    const db = await getDb();
    await db.insert(schema.phoneNumbers).values({ organizationId: T.org.id, e164: "+15125559998", provider: "TWILIO", status: "ACTIVE", forwardingPhone: "+15125550777", ringTimeoutSeconds: 25 });
    const params = { CallSid: "CA300", From: "+15125550142", To: "+15125559998", CallStatus: "ringing" };
    const r = await call(twilioWebhook, "/api/webhooks/twilio/voice", { ...signed("voice", params), csrf: false, origin: null, params: { event: "voice" } });
    expect(r.status).toBe(200);
    expect(r.text).toContain("<Dial");
    expect(r.text).toContain("+15125550777");
    expect(r.text).toContain('timeout="25"');
    expect(r.text).toContain("/api/webhooks/twilio/voice-status");
  });

  it("de-duplicates inbound SMS by MessageSid and ignores unknown numbers", async () => {
    const T = await createTenant({ withNumber: false });
    const db = await getDb();
    await db.insert(schema.phoneNumbers).values({ organizationId: T.org.id, e164: "+15125559997", provider: "TWILIO", status: "ACTIVE", forwardingPhone: "+15125550001" });
    const params = { MessageSid: "SM900", From: "+15125550142", To: "+15125559997", Body: "Hello there" };
    const req = signed("sms", params);
    await call(twilioWebhook, "/api/webhooks/twilio/sms", { ...req, csrf: false, origin: null, params: { event: "sms" } });
    await call(twilioWebhook, "/api/webhooks/twilio/sms", { ...req, csrf: false, origin: null, params: { event: "sms" } });
    const msgs = await db.query.messages.findMany({ where: eq(schema.messages.organizationId, T.org.id) });
    expect(msgs).toHaveLength(1);
    const unknown = { MessageSid: "SM901", From: "+15125550142", To: "+15125550000", Body: "Hello?" };
    const r = await call(twilioWebhook, "/api/webhooks/twilio/sms", { ...signed("sms", unknown), csrf: false, origin: null, params: { event: "sms" } });
    expect(r.status).toBe(200);
    const ev = await db.query.webhookEvents.findFirst({ where: eq(schema.webhookEvents.externalId, "sms:SM901") });
    expect(ev?.status).toBe("IGNORED");
  });
});

describe("Stripe webhook", () => {
  it("rejects requests without a valid signature", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_placeholder";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_placeholder";
    resetEnvCache();
    const none = await call(stripeWebhook, "/api/webhooks/stripe", { rawBody: JSON.stringify({ id: "evt_1", type: "invoice.paid" }), contentType: "application/json", csrf: false, origin: null });
    expect(none.status).toBe(403);
    const bad = await call(stripeWebhook, "/api/webhooks/stripe", { rawBody: JSON.stringify({ id: "evt_1", type: "invoice.paid" }), contentType: "application/json", headers: { "stripe-signature": "t=1,v1=deadbeef" }, csrf: false, origin: null });
    expect(bad.status).toBe(403);
  });
});
