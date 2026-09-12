import { and, desc, eq, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { getDb, schema, type DbOrTx } from "@/db/client";
import type { PlanLimits } from "@/db/schema/billing";
import { audit } from "@/lib/audit";
import { getPlan, PLAN_CATALOG, TRIAL_DAYS, type PlanCode } from "@/lib/billing/plans";
import { env } from "@/lib/env";
import { badRequest, notFound, planLimit, setupRequired } from "@/lib/errors";
import { logger } from "@/lib/observability/logger";
import { getBillingProvider } from "@/lib/providers/billing/stripe";
import { billingEmail } from "@/lib/providers/email/templates";
import { sendEmailInBackground } from "@/lib/providers/email";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";

export type UsageMetric = (typeof schema.usageMetric.enumValues)[number];

export function currentPeriod(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function getSubscription(organizationId: string, db?: DbOrTx) {
  const d = db ?? (await getDb());
  const sub = await d.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, organizationId) });
  return sub ?? null;
}

/** Entitlement check used by every limit-enforcing path. Inactive subscriptions get STARTER limits with zero SMS/AI. */
export async function getPlanLimits(organizationId: string, db?: DbOrTx): Promise<PlanLimits & { active: boolean; planCode: PlanCode; status: string }> {
  const sub = await getSubscription(organizationId, db);
  const planCode: PlanCode = sub?.planCode ?? "STARTER";
  const status = sub?.status ?? "CANCELED";
  const active = status === "ACTIVE" || status === "TRIALING" || status === "PAST_DUE";
  const limits = getPlan(planCode).limits;
  if (!active) return { ...limits, smsPerMonth: 0, aiConversationsPerMonth: 0, aiTokensPerMonth: 0, active, planCode, status };
  return { ...limits, active, planCode, status };
}

export async function getUsage(organizationId: string, period = currentPeriod(), db?: DbOrTx): Promise<Record<UsageMetric, number>> {
  const d = db ?? (await getDb());
  const rows = await d.query.usageRecords.findMany({ where: and(eq(schema.usageRecords.organizationId, organizationId), eq(schema.usageRecords.period, period)) });
  const out: Record<UsageMetric, number> = { SMS_SENT: 0, SMS_RECEIVED: 0, AI_CONVERSATION: 0, AI_TOKENS: 0, CALLS: 0 };
  for (const r of rows) out[r.metric] = r.quantity;
  return out;
}

export async function incrementUsage(organizationId: string, metric: UsageMetric, quantity = 1, db?: DbOrTx): Promise<void> {
  const d = db ?? (await getDb());
  await d
    .insert(schema.usageRecords)
    .values({ organizationId, period: currentPeriod(), metric, quantity })
    .onConflictDoUpdate({
      target: [schema.usageRecords.organizationId, schema.usageRecords.period, schema.usageRecords.metric],
      set: { quantity: sql`${schema.usageRecords.quantity} + ${quantity}`, updatedAt: new Date() },
    });
}

/** Throws PLAN_LIMIT when a metric would exceed the plan. */
export async function assertWithinLimit(organizationId: string, metric: "SMS_SENT" | "AI_CONVERSATION" | "AI_TOKENS", db?: DbOrTx): Promise<{ used: number; limit: number }> {
  const [limits, usage] = await Promise.all([getPlanLimits(organizationId, db), getUsage(organizationId, currentPeriod(), db)]);
  const limit = metric === "SMS_SENT" ? limits.smsPerMonth : metric === "AI_CONVERSATION" ? limits.aiConversationsPerMonth : limits.aiTokensPerMonth;
  const used = usage[metric];
  if (!limits.active) throw planLimit("Your subscription is not active. Update billing to keep recovering leads.");
  if (used >= limit) throw planLimit(`Monthly ${metric === "SMS_SENT" ? "message" : "AI"} limit reached for the ${limits.planCode} plan.`);
  return { used, limit };
}

// ---------------------------------------------------------------------------------------------
// Customer-facing billing actions
// ---------------------------------------------------------------------------------------------

export async function getBillingOverview(ctx: TenantContext) {
  requirePermission(ctx, "billing:read");
  const db = await getDb();
  const [sub, usage, invoices] = await Promise.all([
    getSubscription(ctx.organizationId),
    getUsage(ctx.organizationId),
    db.query.invoices.findMany({ where: eq(schema.invoices.organizationId, ctx.organizationId), orderBy: [desc(schema.invoices.createdAt)], limit: 24 }),
  ]);
  const provider = await getBillingProvider();
  const plan = sub ? getPlan(sub.planCode) : null;
  return {
    configured: provider.configured,
    subscription: sub
      ? {
          planCode: sub.planCode,
          planName: plan?.name,
          status: sub.status,
          interval: sub.interval,
          currentPeriodEnd: sub.currentPeriodEnd,
          trialEndsAt: sub.trialEndsAt,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          hasStripeSubscription: Boolean(sub.stripeSubscriptionId),
        }
      : null,
    limits: plan?.limits ?? null,
    usage,
    invoices: invoices.map((i) => ({ id: i.id, number: i.number, status: i.status, amountDueCents: i.amountDueCents, amountPaidCents: i.amountPaidCents, hostedInvoiceUrl: i.hostedInvoiceUrl, invoicePdfUrl: i.invoicePdfUrl, createdAt: i.createdAt, paidAt: i.paidAt })),
    plans: PLAN_CATALOG,
  };
}

export async function startCheckout(ctx: TenantContext, input: { plan: PlanCode; interval: "MONTH" | "YEAR" }, userEmail: string) {
  requirePermission(ctx, "billing:manage");
  if (ctx.isDemo) throw badRequest("Billing is disabled for the demo workspace.");
  const provider = await getBillingProvider();
  if (!provider.configured) throw setupRequired("Billing is not configured yet. Add your Stripe keys (see docs/STRIPE.md).");
  const priceId = provider.priceIdFor(input.plan, input.interval);
  if (!priceId) throw setupRequired(`No Stripe price configured for ${input.plan} ${input.interval}. See docs/STRIPE.md.`);

  const db = await getDb();
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, ctx.organizationId) });
  if (!org) throw notFound();
  const sub = await getSubscription(ctx.organizationId);

  const customerId = await provider.ensureCustomer({ existingCustomerId: sub?.stripeCustomerId ?? null, email: userEmail, name: org.name, organizationId: org.id });
  if (!sub?.stripeCustomerId) {
    await db.update(schema.subscriptions).set({ stripeCustomerId: customerId, updatedAt: new Date() }).where(eq(schema.subscriptions.organizationId, ctx.organizationId));
  }

  // Already subscribed → change plan in place rather than opening a second checkout.
  if (sub?.stripeSubscriptionId && (sub.status === "ACTIVE" || sub.status === "TRIALING" || sub.status === "PAST_DUE")) {
    await provider.changePlan({ subscriptionId: sub.stripeSubscriptionId, priceId });
    await audit(ctx, "billing.subscription_changed", { metadata: { plan: input.plan, interval: input.interval, via: "change" } });
    return { url: `${env().APP_URL}/app/settings/billing?changed=1` };
  }

  const remainingTrial = sub?.trialEndsAt && sub.status === "TRIALING" ? Math.max(0, Math.ceil((sub.trialEndsAt.getTime() - Date.now()) / 86400000)) : 0;
  const { url } = await provider.createCheckoutSession({
    customerId,
    priceId,
    organizationId: ctx.organizationId,
    successUrl: `${env().APP_URL}/app/settings/billing?success=1`,
    cancelUrl: `${env().APP_URL}/app/settings/billing?canceled=1`,
    trialDays: remainingTrial > 0 ? remainingTrial : undefined,
  });
  await audit(ctx, "billing.checkout_started", { metadata: { plan: input.plan, interval: input.interval } });
  return { url };
}

export async function openPortal(ctx: TenantContext) {
  requirePermission(ctx, "billing:manage");
  const provider = await getBillingProvider();
  if (!provider.configured) throw setupRequired("Billing is not configured yet.");
  const sub = await getSubscription(ctx.organizationId);
  if (!sub?.stripeCustomerId) throw badRequest("No billing account yet. Choose a plan first.");
  const { url } = await provider.createPortalSession({ customerId: sub.stripeCustomerId, returnUrl: `${env().APP_URL}/app/settings/billing` });
  await audit(ctx, "billing.portal_opened");
  return { url };
}

export async function setCancelAtPeriodEnd(ctx: TenantContext, cancel: boolean) {
  requirePermission(ctx, "billing:manage");
  const provider = await getBillingProvider();
  const sub = await getSubscription(ctx.organizationId);
  if (!sub?.stripeSubscriptionId) throw badRequest("There is no active paid subscription to change.");
  await provider.cancelAtPeriodEnd(sub.stripeSubscriptionId, cancel);
  const db = await getDb();
  await db.update(schema.subscriptions).set({ cancelAtPeriodEnd: cancel, updatedAt: new Date() }).where(eq(schema.subscriptions.id, sub.id));
  await audit(ctx, "billing.subscription_changed", { metadata: { cancelAtPeriodEnd: cancel } });
}

// ---------------------------------------------------------------------------------------------
// Webhook synchronisation (called only from the verified Stripe webhook handler)
// ---------------------------------------------------------------------------------------------

function mapStatus(s: Stripe.Subscription.Status): (typeof schema.subscriptionStatus.enumValues)[number] {
  switch (s) {
    case "trialing":
      return "TRIALING";
    case "active":
      return "ACTIVE";
    case "past_due":
      return "PAST_DUE";
    case "canceled":
      return "CANCELED";
    case "unpaid":
      return "UNPAID";
    case "incomplete":
      return "INCOMPLETE";
    case "incomplete_expired":
      return "INCOMPLETE_EXPIRED";
    case "paused":
      return "PAUSED";
    default:
      return "INCOMPLETE";
  }
}

async function ownerEmails(organizationId: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db
    .select({ email: schema.users.email })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.memberships.userId, schema.users.id))
    .where(and(eq(schema.memberships.organizationId, organizationId), eq(schema.memberships.role, "OWNER")));
  return rows.map((r) => r.email);
}

export async function syncSubscriptionFromStripe(sub: Stripe.Subscription, eventCreated: number): Promise<void> {
  const db = await getDb();
  const provider = await getBillingProvider();
  const orgId = sub.metadata?.organizationId;
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const existing = orgId
    ? await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, orgId) })
    : await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.stripeCustomerId, customerId) });
  if (!existing) {
    logger.warn({ customerId, orgId }, "stripe subscription for unknown organization");
    return;
  }
  // Ignore out-of-order events.
  if (existing.lastEventCreated && existing.lastEventCreated > eventCreated) return;

  const item = sub.items.data[0];
  const priceId = item?.price.id ?? null;
  const mapped = priceId ? provider.planForPriceId(priceId) : null;
  const status = mapStatus(sub.status);
  const periodEnd = item?.current_period_end ?? null;
  const periodStart = item?.current_period_start ?? null;

  await db
    .update(schema.subscriptions)
    .set({
      stripeSubscriptionId: sub.id,
      stripeCustomerId: customerId,
      stripePriceId: priceId,
      planCode: mapped?.plan ?? existing.planCode,
      interval: mapped?.interval ?? existing.interval,
      status,
      currentPeriodStart: periodStart ? new Date(periodStart * 1000) : existing.currentPeriodStart,
      currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : existing.currentPeriodEnd,
      trialEndsAt: sub.trial_end ? new Date(sub.trial_end * 1000) : null,
      cancelAtPeriodEnd: sub.cancel_at_period_end,
      canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
      lastEventCreated: eventCreated,
      updatedAt: new Date(),
    })
    .where(eq(schema.subscriptions.id, existing.id));

  if (existing.status !== status) {
    await audit({ organizationId: existing.organizationId, userId: "00000000-0000-0000-0000-000000000000", ipAddress: null, userAgentHash: null, actorLabel: "Stripe" }, "billing.subscription_changed", {
      metadata: { from: existing.status, to: status, plan: mapped?.plan },
    });
    if (status === "PAST_DUE" || status === "UNPAID") {
      for (const email of await ownerEmails(existing.organizationId)) {
        sendEmailInBackground(billingEmail(email, "Payment failed for your RevenueRecover AI subscription", "We could not collect your latest payment. Update your payment method to keep your assistant answering missed calls."));
      }
    }
  }
}

export async function syncInvoiceFromStripe(inv: Stripe.Invoice): Promise<void> {
  const db = await getDb();
  const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
  if (!customerId) return;
  const sub = await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.stripeCustomerId, customerId) });
  if (!sub) return;
  const status = (inv.status ?? "draft").toUpperCase() as (typeof schema.invoiceStatus.enumValues)[number];
  await db
    .insert(schema.invoices)
    .values({
      organizationId: sub.organizationId,
      stripeInvoiceId: inv.id!,
      number: inv.number,
      status,
      amountDueCents: inv.amount_due,
      amountPaidCents: inv.amount_paid,
      currency: inv.currency,
      hostedInvoiceUrl: inv.hosted_invoice_url,
      invoicePdfUrl: inv.invoice_pdf,
      periodStart: inv.period_start ? new Date(inv.period_start * 1000) : null,
      periodEnd: inv.period_end ? new Date(inv.period_end * 1000) : null,
      paidAt: inv.status_transitions?.paid_at ? new Date(inv.status_transitions.paid_at * 1000) : null,
    })
    .onConflictDoUpdate({
      target: schema.invoices.stripeInvoiceId,
      set: { status, amountPaidCents: inv.amount_paid, hostedInvoiceUrl: inv.hosted_invoice_url, invoicePdfUrl: inv.invoice_pdf, paidAt: inv.status_transitions?.paid_at ? new Date(inv.status_transitions.paid_at * 1000) : null },
    });
}

/** Trial bookkeeping run by the scheduler: expire trials that never converted. */
export async function expireLapsedTrials(): Promise<number> {
  const db = await getDb();
  const rows = await db
    .update(schema.subscriptions)
    .set({ status: "CANCELED", canceledAt: new Date(), updatedAt: new Date() })
    .where(and(eq(schema.subscriptions.status, "TRIALING"), sql`${schema.subscriptions.trialEndsAt} < now()`, sql`${schema.subscriptions.stripeSubscriptionId} is null`))
    .returning({ id: schema.subscriptions.id });
  return rows.length;
}

export { TRIAL_DAYS };
