import { NextResponse, type NextRequest } from "next/server";
import { clientIp, type RouteParams } from "@/lib/api/handler";
import { markWebhookFailed, markWebhookIgnored, markWebhookProcessed, parseFormParams, recordForgery, recordWebhookEvent, sanitizePayload } from "@/lib/api/webhooks";
import { messagingProviderByName, telephonyProviderByName, webhookBaseUrl } from "@/lib/providers/messaging";
import { rateLimit, RULES } from "@/lib/rate-limit";
import { recordCallOutcome, recordInboundCallStart, resolveBusinessNumber } from "@/services/call.service";
import { handleDeliveryStatus, handleInboundSms } from "@/services/conversation.service";

/**
 * Twilio webhooks. Every request is signature-verified against the exact public URL Twilio called
 * (TWILIO_WEBHOOK_BASE_URL / APP_URL + path), then de-duplicated via webhook_events.
 *
 *   POST /api/webhooks/twilio/voice          — inbound call: forward to the owner
 *   POST /api/webhooks/twilio/voice-status   — <Dial> action: answered / no-answer / busy
 *   POST /api/webhooks/twilio/sms            — inbound SMS
 *   POST /api/webhooks/twilio/sms-status     — delivery status
 *
 * Nothing here is reachable with a customer session; nothing here trusts the body before the
 * signature passes. The path `/voice/status` is accepted as an alias for `voice-status`.
 */
export async function POST(req: NextRequest, ctx: RouteParams) {
  const { event } = await ctx.params;
  const ip = clientIp(req);
  const rl = await rateLimit(`webhook:twilio:${ip ?? "unknown"}`, RULES.webhookProvider);
  if (!rl.allowed) return new NextResponse("rate limited", { status: 429 });

  const params = await parseFormParams(req);
  const url = `${webhookBaseUrl()}/api/webhooks/twilio/${event}`;
  const signature = req.headers.get("x-twilio-signature");
  const messaging = messagingProviderByName("twilio");
  const telephony = telephonyProviderByName("twilio");

  if (!messaging.configured || !messaging.verifyWebhook({ url, params, signature })) {
    await recordForgery("twilio", ip, `event=${event} configured=${messaging.configured}`);
    return new NextResponse("forbidden", { status: 403 });
  }

  switch (event) {
    case "voice": {
      const start = { providerCallId: params.CallSid, from: params.From, to: params.To };
      if (!start.providerCallId || !start.from || !start.to) return new NextResponse("bad request", { status: 400 });
      const resolved = await recordInboundCallStart("twilio", start);
      if (!resolved) return twiml(telephony.emptyResponse());
      const { number, org } = resolved;
      const forwardTo = number.forwardingPhone ?? org.forwardingPhone;
      if (!forwardTo || !number.voiceEnabled) return twiml(telephony.missedCallResponse({ businessName: org.name }));
      return twiml(telephony.answerInbound({ forwardTo, ringTimeoutSeconds: number.ringTimeoutSeconds, statusCallbackUrl: `${webhookBaseUrl()}/api/webhooks/twilio/voice-status`, callerId: params.From }));
    }
    case "voice-status":
    case "status": {
      const update = telephony.parseDialStatus(params);
      if (!update.providerCallId) return new NextResponse("bad request", { status: 400 });
      const rec = await recordWebhookEvent({ provider: "twilio", externalId: `call:${update.providerCallId}:dial`, eventType: `call.${update.outcome.toLowerCase()}`, payload: sanitizePayload(params) });
      if (rec.duplicate) return twiml(telephony.emptyResponse());
      try {
        const res = await recordCallOutcome("twilio", update);
        const owner = await resolveBusinessNumber(update.to);
        await markWebhookProcessed(rec.id, owner?.org.id);
        if (res.missed) return twiml(telephony.missedCallResponse({ businessName: owner?.org.name ?? "us" }));
        return twiml(telephony.emptyResponse());
      } catch (err) {
        await markWebhookFailed(rec.id, err);
        // Return 200 with a graceful message so Twilio does not retry into an error loop; the
        // failure is visible on the admin dashboard for replay.
        return twiml(telephony.emptyResponse());
      }
    }
    case "sms": {
      const inbound = messaging.parseInbound(params);
      if (!inbound.providerMessageId || !inbound.from || !inbound.to) return new NextResponse("bad request", { status: 400 });
      const rec = await recordWebhookEvent({ provider: "twilio", externalId: `sms:${inbound.providerMessageId}`, eventType: "sms.inbound", payload: sanitizePayload(params) });
      if (rec.duplicate) return twiml(telephony.emptyResponse());
      try {
        const res = await handleInboundSms("twilio", inbound);
        if (!res.handled) await markWebhookIgnored(rec.id, res.reason ?? "unhandled");
        else await markWebhookProcessed(rec.id);
      } catch (err) {
        await markWebhookFailed(rec.id, err);
      }
      // Empty TwiML: replies are sent asynchronously by the worker.
      return twiml(telephony.emptyResponse());
    }
    case "sms-status": {
      const update = messaging.parseStatus(params);
      if (!update.providerMessageId) return new NextResponse("bad request", { status: 400 });
      const rec = await recordWebhookEvent({ provider: "twilio", externalId: `sms:${update.providerMessageId}:${update.status}`, eventType: `sms.${update.status.toLowerCase()}`, payload: sanitizePayload(params) });
      if (rec.duplicate) return new NextResponse(null, { status: 204 });
      try {
        await handleDeliveryStatus(update);
        await markWebhookProcessed(rec.id);
      } catch (err) {
        await markWebhookFailed(rec.id, err);
      }
      return new NextResponse(null, { status: 204 });
    }
    default:
      return new NextResponse("not found", { status: 404 });
  }
}

function twiml(doc: { contentType: string; body: string }) {
  return new NextResponse(doc.body, { status: 200, headers: { "content-type": doc.contentType } });
}
