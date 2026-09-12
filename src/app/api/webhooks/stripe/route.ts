import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { clientIp } from "@/lib/api/handler";
import { markWebhookFailed, markWebhookIgnored, markWebhookProcessed, recordForgery, recordWebhookEvent } from "@/lib/api/webhooks";
import { getBillingProvider } from "@/lib/providers/billing/stripe";
import { rateLimit, RULES } from "@/lib/rate-limit";
import { syncInvoiceFromStripe, syncSubscriptionFromStripe } from "@/services/billing.service";

/**
 * Stripe webhook. Raw body + `Stripe-Signature` are verified with the webhook secret (300 s
 * tolerance → replay protection). Event ids are unique in webhook_events → duplicate deliveries
 * are acknowledged without re-processing.
 */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rl = await rateLimit(`webhook:stripe:${ip ?? "unknown"}`, RULES.webhookProvider);
  if (!rl.allowed) return new NextResponse("rate limited", { status: 429 });

  const provider = await getBillingProvider();
  const signature = req.headers.get("stripe-signature");
  const raw = await req.text();
  if (!provider.configured || !signature) {
    await recordForgery("stripe", ip, "missing signature or unconfigured");
    return new NextResponse("forbidden", { status: 403 });
  }
  let event: Stripe.Event;
  try {
    event = provider.constructEvent(raw, signature);
  } catch (err) {
    await recordForgery("stripe", ip, err instanceof Error ? err.message : "bad signature");
    return new NextResponse("forbidden", { status: 403 });
  }

  const rec = await recordWebhookEvent({ provider: "stripe", externalId: event.id, eventType: event.type, payload: { livemode: event.livemode, created: event.created } });
  if (rec.duplicate) return NextResponse.json({ received: true, duplicate: true });

  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "customer.subscription.paused":
      case "customer.subscription.resumed":
      case "customer.subscription.trial_will_end":
        await syncSubscriptionFromStripe(event.data.object as Stripe.Subscription, event.created);
        break;
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (typeof session.subscription === "string") {
          const sub = await provider.retrieveSubscription(session.subscription);
          await syncSubscriptionFromStripe(sub, event.created);
        }
        break;
      }
      case "invoice.paid":
      case "invoice.payment_failed":
      case "invoice.finalized":
      case "invoice.voided":
      case "invoice.marked_uncollectible":
        await syncInvoiceFromStripe(event.data.object as Stripe.Invoice);
        break;
      default:
        await markWebhookIgnored(rec.id, `unhandled event ${event.type}`);
        return NextResponse.json({ received: true });
    }
    await markWebhookProcessed(rec.id);
    return NextResponse.json({ received: true });
  } catch (err) {
    await markWebhookFailed(rec.id, err);
    // 500 makes Stripe retry with backoff; the unique event id keeps the retry idempotent.
    return new NextResponse("processing failed", { status: 500 });
  }
}
