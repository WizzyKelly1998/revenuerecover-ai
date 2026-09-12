import { env } from "@/lib/env";
import { SimulatedMessagingProvider, SimulatedTelephonyProvider } from "./simulated";
import { TwilioMessagingProvider, TwilioTelephonyProvider } from "./twilio";
import type { MessagingProvider, TelephonyProvider } from "./types";

const simulatedMessaging = new SimulatedMessagingProvider();
const simulatedTelephony = new SimulatedTelephonyProvider();
const twilioMessaging = new TwilioMessagingProvider();
const twilioTelephony = new TwilioTelephonyProvider();

/**
 * Provider selection. Demo organizations ALWAYS get the simulated provider regardless of env —
 * this is the guarantee that demo mode cannot send a real SMS.
 */
export function getMessagingProvider(opts: { isDemo: boolean }): MessagingProvider {
  if (opts.isDemo) return simulatedMessaging;
  if (env().MESSAGING_PROVIDER === "twilio" && twilioMessaging.configured) return twilioMessaging;
  return simulatedMessaging;
}

export function getTelephonyProvider(opts: { isDemo: boolean }): TelephonyProvider {
  if (opts.isDemo) return simulatedTelephony;
  if (env().MESSAGING_PROVIDER === "twilio" && twilioMessaging.configured) return twilioTelephony;
  return simulatedTelephony;
}

export function messagingProviderByName(name: "twilio" | "simulated"): MessagingProvider {
  return name === "twilio" ? twilioMessaging : simulatedMessaging;
}

export function telephonyProviderByName(name: "twilio" | "simulated"): TelephonyProvider {
  return name === "twilio" ? twilioTelephony : simulatedTelephony;
}

/** Absolute URL for provider callbacks. Uses TWILIO_WEBHOOK_BASE_URL when tunnelling locally. */
export function webhookBaseUrl(): string {
  return (env().TWILIO_WEBHOOK_BASE_URL ?? env().APP_URL).replace(/\/$/, "");
}

export * from "./types";
export { SimulatedMessagingProvider, SimulatedTelephonyProvider };
