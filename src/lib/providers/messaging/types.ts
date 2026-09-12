/**
 * Provider-neutral messaging + telephony contracts. Business logic depends only on these.
 */

export interface OutboundSms {
  to: string; // E.164
  from: string; // E.164 business number
  body: string;
  /** Provider status callback URL (absolute). */
  statusCallbackUrl?: string;
  /** Our idempotency key, forwarded to the provider when supported. */
  clientReference?: string;
}

export interface SendResult {
  providerMessageId: string;
  status: "QUEUED" | "SENT" | "DELIVERED" | "FAILED";
  segments: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface InboundSms {
  providerMessageId: string;
  from: string;
  to: string;
  body: string;
  receivedAt: Date;
  numMedia: number;
}

export interface DeliveryStatusUpdate {
  providerMessageId: string;
  status: "QUEUED" | "SENT" | "DELIVERED" | "FAILED" | "UNDELIVERED";
  errorCode?: string;
  errorMessage?: string;
}

export type CallOutcome = "ANSWERED" | "MISSED" | "BUSY" | "FAILED" | "VOICEMAIL";

export interface InboundCallStart {
  providerCallId: string;
  from: string;
  to: string;
}

export interface CallStatusUpdate {
  providerCallId: string;
  from: string;
  to: string;
  outcome: CallOutcome;
  durationSeconds: number | null;
}

export interface MessagingProvider {
  readonly name: "twilio" | "simulated";
  readonly configured: boolean;
  send(msg: OutboundSms): Promise<SendResult>;
  /** Verify an inbound webhook. Implementations must use timing-safe comparison. */
  verifyWebhook(opts: { url: string; params: Record<string, string>; signature: string | null }): boolean;
  parseInbound(params: Record<string, string>): InboundSms;
  parseStatus(params: Record<string, string>): DeliveryStatusUpdate;
}

export interface TelephonyProvider {
  readonly name: "twilio" | "simulated";
  /** Build the answer document (TwiML) that forwards the call to the owner's real phone. */
  answerInbound(opts: { forwardTo: string; ringTimeoutSeconds: number; statusCallbackUrl: string; callerId: string }): { contentType: string; body: string };
  /** Interpret the dial-status callback. */
  parseDialStatus(params: Record<string, string>): CallStatusUpdate;
  /** Response after a missed call: brief message then hang up (the text-back does the rest). */
  missedCallResponse(opts: { businessName: string }): { contentType: string; body: string };
  emptyResponse(): { contentType: string; body: string };
  listOwnedNumbers(): Promise<Array<{ e164: string; sid: string; friendlyName: string; smsEnabled: boolean; voiceEnabled: boolean }>>;
  configureNumberWebhooks(opts: { sid: string; voiceUrl: string; smsUrl: string; statusCallbackUrl: string }): Promise<void>;
}
