import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { resetEnvCache } from "@/lib/env";
import { assertWithinLimit, getPlanLimits, getUsage, incrementUsage, syncInvoiceFromStripe, syncSubscriptionFromStripe } from "@/services/billing.service";
import { createTenant } from "../helpers/factories";

function stripeSub(over: Partial<Stripe.Subscription> & { orgId: string; priceId: string; status: Stripe.Subscription.Status }): Stripe.Subscription {
  const now = Math.floor(Date.now() / 1000);
  return {
    id: over.id ?? "sub_123",
    object: "subscription",
    customer: "cus_123",
    status: over.status,
    cancel_at_period_end: over.cancel_at_period_end ?? false,
    canceled_at: null,
    trial_end: null,
    metadata: { organizationId: over.orgId },
    items: { object: "list", data: [{ id: "si_1", price: { id: over.priceId }, current_period_start: now, current_period_end: now + 30 * 86400 }], has_more: false, url: "" },
  } as unknown as Stripe.Subscription;
}

describe("billing synchronisation", () => {
  it("new organizations start on a 14-day BUSINESS trial with plan limits enforced", async () => {
    const T = await createTenant();
    const limits = await getPlanLimits(T.org.id);
    expect(limits.planCode).toBe("BUSINESS");
    expect(limits.status).toBe("TRIALING");
    expect(limits.active).toBe(true);
    expect(limits.smsPerMonth).toBe(3000);
    await incrementUsage(T.org.id, "SMS_SENT", 2999);
    await expect(assertWithinLimit(T.org.id, "SMS_SENT")).resolves.toBeTruthy();
    await incrementUsage(T.org.id, "SMS_SENT", 1);
    await expect(assertWithinLimit(T.org.id, "SMS_SENT")).rejects.toMatchObject({ code: "PLAN_LIMIT" });
    const usage = await getUsage(T.org.id);
    expect(usage.SMS_SENT).toBe(3000);
  });

  it("applies verified Stripe subscription events, maps prices to plans, and ignores stale events", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
    process.env.STRIPE_PRICE_PRO_MONTHLY = "price_pro_m";
    process.env.STRIPE_PRICE_STARTER_YEARLY = "price_starter_y";
    resetEnvCache();
    const T = await createTenant();
    const db = await getDb();

    await syncSubscriptionFromStripe(stripeSub({ orgId: T.org.id, priceId: "price_pro_m", status: "active" }), 1000);
    let sub = await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, T.org.id) });
    expect(sub?.planCode).toBe("PRO");
    expect(sub?.status).toBe("ACTIVE");
    expect(sub?.interval).toBe("MONTH");
    expect(sub?.stripeSubscriptionId).toBe("sub_123");
    expect((await getPlanLimits(T.org.id)).smsPerMonth).toBe(10000);

    // Downgrade to yearly starter, later event.
    await syncSubscriptionFromStripe(stripeSub({ orgId: T.org.id, priceId: "price_starter_y", status: "active" }), 2000);
    sub = await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, T.org.id) });
    expect(sub?.planCode).toBe("STARTER");
    expect(sub?.interval).toBe("YEAR");

    // A stale (older) event arriving late must not roll state back.
    await syncSubscriptionFromStripe(stripeSub({ orgId: T.org.id, priceId: "price_pro_m", status: "active" }), 1500);
    sub = await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, T.org.id) });
    expect(sub?.planCode).toBe("STARTER");

    // Payment failure → PAST_DUE keeps service; cancellation → limits drop to zero.
    await syncSubscriptionFromStripe(stripeSub({ orgId: T.org.id, priceId: "price_starter_y", status: "past_due" }), 3000);
    expect((await getPlanLimits(T.org.id)).active).toBe(true);
    await syncSubscriptionFromStripe(stripeSub({ orgId: T.org.id, priceId: "price_starter_y", status: "canceled" }), 4000);
    const canceled = await getPlanLimits(T.org.id);
    expect(canceled.active).toBe(false);
    expect(canceled.smsPerMonth).toBe(0);
    await expect(assertWithinLimit(T.org.id, "SMS_SENT")).rejects.toMatchObject({ code: "PLAN_LIMIT" });
  });

  it("upserts invoices idempotently", async () => {
    const T = await createTenant();
    const db = await getDb();
    await db.update(schema.subscriptions).set({ stripeCustomerId: "cus_inv" }).where(eq(schema.subscriptions.organizationId, T.org.id));
    const inv = { id: "in_1", customer: "cus_inv", status: "open", amount_due: 24900, amount_paid: 0, currency: "usd", number: "INV-1", hosted_invoice_url: "https://stripe.test/i", invoice_pdf: null, period_start: null, period_end: null, status_transitions: { paid_at: null } } as unknown as Stripe.Invoice;
    await syncInvoiceFromStripe(inv);
    await syncInvoiceFromStripe({ ...inv, status: "paid", amount_paid: 24900, status_transitions: { paid_at: Math.floor(Date.now() / 1000) } } as unknown as Stripe.Invoice);
    const rows = await db.query.invoices.findMany({ where: eq(schema.invoices.organizationId, T.org.id) });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("PAID");
    expect(rows[0].amountPaidCents).toBe(24900);
  });
});
