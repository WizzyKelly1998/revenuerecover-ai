import { randomUUID } from "node:crypto";
import type { CallStatusUpdate, DeliveryStatusUpdate, InboundSms, MessagingProvider, OutboundSms, SendResult, TelephonyProvider } from "./types";

/**
 * Simulated provider for demo workspaces, local development and tests. Never touches the network.
 * Outbound messages are kept in memory so the demo UI and tests can inspect them.
 */
export interface SimulatedOutbound extends OutboundSms {
  id: string;
  at: Date;
}

export class SimulatedMessagingProvider implements MessagingProvider {
  readonly name = "simulated" as const;
  readonly configured = true;
  static outbox: SimulatedOutbound[] = [];
  /** Optional failure injection for tests: return true to fail a send. */
  static failWhen: ((msg: OutboundSms) => boolean) | null = null;

  async send(msg: OutboundSms): Promise<SendResult> {
    const id = `SIM${randomUUID().replace(/-/g, "").slice(0, 30)}`;
    SimulatedMessagingProvider.outbox.push({ ...msg, id, at: new Date() });
    if (SimulatedMessagingProvider.outbox.length > 500) SimulatedMessagingProvider.outbox.shift();
    if (SimulatedMessagingProvider.failWhen?.(msg)) {
      return { providerMessageId: id, status: "FAILED", segments: 1, errorCode: "SIM_FAIL", errorMessage: "Simulated failure" };
    }
    return { providerMessageId: id, status: "SENT", segments: Math.max(1, Math.ceil(msg.body.length / 160)) };
  }

  verifyWebhook(opts: { url: string; params: Record<string, string>; signature: string | null }): boolean {
    // Simulated webhooks are only generated internally; they carry a fixed header.
    return opts.signature === "simulated";
  }

  parseInbound(p: Record<string, string>): InboundSms {
    return { providerMessageId: p.MessageSid ?? `SIM${randomUUID()}`, from: p.From, to: p.To, body: p.Body ?? "", receivedAt: new Date(), numMedia: 0 };
  }

  parseStatus(p: Record<string, string>): DeliveryStatusUpdate {
    return { providerMessageId: p.MessageSid, status: (p.MessageStatus?.toUpperCase() as DeliveryStatusUpdate["status"]) ?? "DELIVERED" };
  }

  static reset() {
    SimulatedMessagingProvider.outbox = [];
    SimulatedMessagingProvider.failWhen = null;
  }
}

export class SimulatedTelephonyProvider implements TelephonyProvider {
  readonly name = "simulated" as const;

  answerInbound(opts: { forwardTo: string; ringTimeoutSeconds: number }) {
    return { contentType: "application/json", body: JSON.stringify({ action: "dial", forwardTo: opts.forwardTo, timeout: opts.ringTimeoutSeconds }) };
  }

  parseDialStatus(p: Record<string, string>): CallStatusUpdate {
    const outcome = (p.Outcome ?? p.DialCallStatus ?? "MISSED").toUpperCase();
    const map: Record<string, CallStatusUpdate["outcome"]> = { "NO-ANSWER": "MISSED", COMPLETED: "ANSWERED", ANSWERED: "ANSWERED", MISSED: "MISSED", BUSY: "BUSY", FAILED: "FAILED", VOICEMAIL: "VOICEMAIL" };
    return { providerCallId: p.CallSid, from: p.From, to: p.To, outcome: map[outcome] ?? "MISSED", durationSeconds: p.DialCallDuration ? Number(p.DialCallDuration) : null };
  }

  missedCallResponse() {
    return { contentType: "application/json", body: JSON.stringify({ action: "hangup" }) };
  }

  emptyResponse() {
    return { contentType: "application/json", body: "{}" };
  }

  async listOwnedNumbers() {
    return [];
  }

  async configureNumberWebhooks() {
    /* nothing to configure */
  }
}
