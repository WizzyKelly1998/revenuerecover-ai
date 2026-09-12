import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import type { CallStatusUpdate, DeliveryStatusUpdate, InboundSms, MessagingProvider, OutboundSms, SendResult, TelephonyProvider } from "./types";

/**
 * Twilio adapter. Signature verification is implemented locally (HMAC-SHA1 over URL + sorted
 * POST params, per Twilio docs) so the webhook path has no dependency on the SDK being loaded.
 */

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function computeTwilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", authToken).update(data).digest("base64");
}

export function verifyTwilioSignature(authToken: string, url: string, params: Record<string, string>, signature: string | null): boolean {
  if (!signature) return false;
  const expected = computeTwilioSignature(authToken, url, params);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function mapMessageStatus(s: string): DeliveryStatusUpdate["status"] {
  switch (s) {
    case "queued":
    case "accepted":
    case "scheduled":
      return "QUEUED";
    case "sending":
    case "sent":
      return "SENT";
    case "delivered":
    case "read":
      return "DELIVERED";
    case "undelivered":
      return "UNDELIVERED";
    case "failed":
    case "canceled":
      return "FAILED";
    default:
      return "QUEUED";
  }
}

export class TwilioMessagingProvider implements MessagingProvider {
  readonly name = "twilio" as const;

  get configured() {
    return Boolean(env().TWILIO_ACCOUNT_SID && env().TWILIO_AUTH_TOKEN);
  }

  async send(msg: OutboundSms): Promise<SendResult> {
    const e = env();
    const { default: twilio } = await import("twilio");
    const client = twilio(e.TWILIO_ACCOUNT_SID, e.TWILIO_AUTH_TOKEN);
    const res = await client.messages.create({
      to: msg.to,
      body: msg.body,
      ...(e.TWILIO_MESSAGING_SERVICE_SID ? { messagingServiceSid: e.TWILIO_MESSAGING_SERVICE_SID } : { from: msg.from }),
      statusCallback: msg.statusCallbackUrl,
    });
    return {
      providerMessageId: res.sid,
      status: mapMessageStatus(res.status) === "UNDELIVERED" ? "FAILED" : (mapMessageStatus(res.status) as SendResult["status"]),
      segments: Number(res.numSegments ?? 1),
      errorCode: res.errorCode ? String(res.errorCode) : undefined,
      errorMessage: res.errorMessage ?? undefined,
    };
  }

  verifyWebhook(opts: { url: string; params: Record<string, string>; signature: string | null }): boolean {
    const token = env().TWILIO_AUTH_TOKEN;
    if (!token) return false;
    return verifyTwilioSignature(token, opts.url, opts.params, opts.signature);
  }

  parseInbound(p: Record<string, string>): InboundSms {
    return { providerMessageId: p.MessageSid ?? p.SmsSid, from: p.From, to: p.To, body: p.Body ?? "", receivedAt: new Date(), numMedia: Number(p.NumMedia ?? 0) };
  }

  parseStatus(p: Record<string, string>): DeliveryStatusUpdate {
    return { providerMessageId: p.MessageSid ?? p.SmsSid, status: mapMessageStatus(p.MessageStatus ?? p.SmsStatus ?? ""), errorCode: p.ErrorCode, errorMessage: p.ErrorMessage };
  }
}

export class TwilioTelephonyProvider implements TelephonyProvider {
  readonly name = "twilio" as const;

  answerInbound(opts: { forwardTo: string; ringTimeoutSeconds: number; statusCallbackUrl: string; callerId: string }) {
    // The owner's phone rings first. If nobody answers within the timeout, Twilio POSTs the
    // DialCallStatus to `action`, where we decide what to do next.
    const body =
      `<?xml version="1.0" encoding="UTF-8"?><Response>` +
      `<Dial timeout="${Math.max(5, Math.min(60, opts.ringTimeoutSeconds))}" action="${escapeXml(opts.statusCallbackUrl)}" method="POST" callerId="${escapeXml(opts.callerId)}">` +
      `<Number>${escapeXml(opts.forwardTo)}</Number></Dial></Response>`;
    return { contentType: "text/xml", body };
  }

  parseDialStatus(p: Record<string, string>): CallStatusUpdate {
    const status = p.DialCallStatus ?? p.CallStatus ?? "";
    let outcome: CallStatusUpdate["outcome"];
    switch (status) {
      case "completed":
      case "answered":
      case "in-progress":
        outcome = "ANSWERED";
        break;
      case "busy":
        outcome = "BUSY";
        break;
      case "no-answer":
      case "canceled":
        outcome = "MISSED";
        break;
      default:
        outcome = "FAILED";
    }
    const dur = p.DialCallDuration ?? p.CallDuration;
    // A very short "completed" dial usually means voicemail picked up; treat as missed so the caller gets a text.
    if (outcome === "ANSWERED" && dur !== undefined && Number(dur) < 8) outcome = "VOICEMAIL";
    return { providerCallId: p.CallSid, from: p.From, to: p.To, outcome, durationSeconds: dur !== undefined ? Number(dur) : null };
  }

  missedCallResponse(opts: { businessName: string }) {
    const body = `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Joanna">Thanks for calling ${escapeXml(opts.businessName)}. We could not pick up right now, but we are texting you at this number so we can help right away.</Say><Hangup/></Response>`;
    return { contentType: "text/xml", body };
  }

  emptyResponse() {
    return { contentType: "text/xml", body: `<?xml version="1.0" encoding="UTF-8"?><Response/>` };
  }

  async listOwnedNumbers() {
    const e = env();
    const { default: twilio } = await import("twilio");
    const client = twilio(e.TWILIO_ACCOUNT_SID, e.TWILIO_AUTH_TOKEN);
    const list = await client.incomingPhoneNumbers.list({ limit: 100 });
    return list.map((n) => ({ e164: n.phoneNumber, sid: n.sid, friendlyName: n.friendlyName, smsEnabled: Boolean(n.capabilities?.sms), voiceEnabled: Boolean(n.capabilities?.voice) }));
  }

  async configureNumberWebhooks(opts: { sid: string; voiceUrl: string; smsUrl: string; statusCallbackUrl: string }) {
    const e = env();
    const { default: twilio } = await import("twilio");
    const client = twilio(e.TWILIO_ACCOUNT_SID, e.TWILIO_AUTH_TOKEN);
    await client.incomingPhoneNumbers(opts.sid).update({ voiceUrl: opts.voiceUrl, voiceMethod: "POST", smsUrl: opts.smsUrl, smsMethod: "POST", statusCallback: opts.statusCallbackUrl, statusCallbackMethod: "POST" });
  }
}
