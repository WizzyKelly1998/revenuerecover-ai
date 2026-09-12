import type Stripe from "stripe";
import { env } from "@/lib/env";
import { setupRequired } from "@/lib/errors";
import type { PlanCode } from "@/lib/billing/plans";

/**
 * Thin Stripe adapter. Business logic (plan sync, entitlements) lives in services/billing.service.ts
 * so the provider can be swapped or mocked.
 */

export interface BillingProvider {
  readonly configured: boolean;
  priceIdFor(plan: PlanCode, interval: "MONTH" | "YEAR"): string | null;
  planForPriceId(priceId: string): { plan: PlanCode; interval: "MONTH" | "YEAR" } | null;
  ensureCustomer(opts: { existingCustomerId: string | null; email: string; name: string; organizationId: string }): Promise<string>;
  createCheckoutSession(opts: { customerId: string; priceId: string; organizationId: string; successUrl: string; cancelUrl: string; trialDays?: number }): Promise<{ url: string }>;
  createPortalSession(opts: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
  changePlan(opts: { subscriptionId: string; priceId: string }): Promise<void>;
  cancelAtPeriodEnd(subscriptionId: string, cancel: boolean): Promise<void>;
  constructEvent(rawBody: string, signature: string): Stripe.Event;
  retrieveSubscription(id: string): Promise<Stripe.Subscription>;
}

let stripeClient: Stripe | null = null;

async function client(): Promise<Stripe> {
  if (stripeClient) return stripeClient;
  const key = env().STRIPE_SECRET_KEY;
  if (!key) throw setupRequired("Billing is not configured. Add STRIPE_SECRET_KEY to enable subscriptions.");
  const { default: StripeCtor } = await import("stripe");
  stripeClient = new StripeCtor(key, { typescript: true, appInfo: { name: "RevenueRecover AI" } });
  return stripeClient;
}

class StripeProvider implements BillingProvider {
  get configured() {
    return Boolean(env().STRIPE_SECRET_KEY && env().STRIPE_WEBHOOK_SECRET);
  }

  priceIdFor(plan: PlanCode, interval: "MONTH" | "YEAR"): string | null {
    const e = env();
    const map: Record<string, string | undefined> = {
      "STARTER:MONTH": e.STRIPE_PRICE_STARTER_MONTHLY,
      "STARTER:YEAR": e.STRIPE_PRICE_STARTER_YEARLY,
      "BUSINESS:MONTH": e.STRIPE_PRICE_BUSINESS_MONTHLY,
      "BUSINESS:YEAR": e.STRIPE_PRICE_BUSINESS_YEARLY,
      "PRO:MONTH": e.STRIPE_PRICE_PRO_MONTHLY,
      "PRO:YEAR": e.STRIPE_PRICE_PRO_YEARLY,
    };
    return map[`${plan}:${interval}`] ?? null;
  }

  planForPriceId(priceId: string) {
    for (const plan of ["STARTER", "BUSINESS", "PRO"] as PlanCode[]) {
      for (const interval of ["MONTH", "YEAR"] as const) {
        if (this.priceIdFor(plan, interval) === priceId) return { plan, interval };
      }
    }
    return null;
  }

  async ensureCustomer(opts: { existingCustomerId: string | null; email: string; name: string; organizationId: string }) {
    const stripe = await client();
    if (opts.existingCustomerId) return opts.existingCustomerId;
    const customer = await stripe.customers.create({ email: opts.email, name: opts.name, metadata: { organizationId: opts.organizationId } });
    return customer.id;
  }

  async createCheckoutSession(opts: { customerId: string; priceId: string; organizationId: string; successUrl: string; cancelUrl: string; trialDays?: number }) {
    const stripe = await client();
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: opts.customerId,
      line_items: [{ price: opts.priceId, quantity: 1 }],
      success_url: opts.successUrl,
      cancel_url: opts.cancelUrl,
      allow_promotion_codes: true,
      client_reference_id: opts.organizationId,
      subscription_data: { metadata: { organizationId: opts.organizationId }, ...(opts.trialDays ? { trial_period_days: opts.trialDays } : {}) },
      metadata: { organizationId: opts.organizationId },
    });
    if (!session.url) throw new Error("Stripe did not return a checkout URL");
    return { url: session.url };
  }

  async createPortalSession(opts: { customerId: string; returnUrl: string }) {
    const stripe = await client();
    const session = await stripe.billingPortal.sessions.create({ customer: opts.customerId, return_url: opts.returnUrl });
    return { url: session.url };
  }

  async changePlan(opts: { subscriptionId: string; priceId: string }) {
    const stripe = await client();
    const sub = await stripe.subscriptions.retrieve(opts.subscriptionId);
    const item = sub.items.data[0];
    await stripe.subscriptions.update(opts.subscriptionId, {
      items: [{ id: item.id, price: opts.priceId }],
      proration_behavior: "create_prorations",
      cancel_at_period_end: false,
    });
  }

  async cancelAtPeriodEnd(subscriptionId: string, cancel: boolean) {
    const stripe = await client();
    await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: cancel });
  }

  constructEvent(rawBody: string, signature: string): Stripe.Event {
    const secret = env().STRIPE_WEBHOOK_SECRET;
    if (!secret) throw setupRequired("STRIPE_WEBHOOK_SECRET is not configured");
    if (!stripeClient) throw new Error("Stripe client not initialised; call getBillingProvider().init() first");
    // 300 s tolerance = replay protection.
    return stripeClient.webhooks.constructEvent(rawBody, signature, secret, 300);
  }

  async retrieveSubscription(id: string) {
    const stripe = await client();
    return stripe.subscriptions.retrieve(id);
  }

  async init() {
    if (env().STRIPE_SECRET_KEY) await client();
  }
}

const provider = new StripeProvider();

export async function getBillingProvider(): Promise<StripeProvider> {
  await provider.init();
  return provider;
}
