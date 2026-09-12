import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_common";
import { organizations } from "./organizations";

export const planCode = pgEnum("plan_code", ["STARTER", "BUSINESS", "PRO"]);

export type PlanLimits = {
  phoneNumbers: number;
  teamMembers: number;
  smsPerMonth: number;
  aiConversationsPerMonth: number;
  aiTokensPerMonth: number;
  automations: number;
  knowledgeEntries: number;
  apiAccess: boolean;
  prioritySupport: boolean;
};

/** Seeded plan catalog. Stripe price IDs come from env so the same code works in test/live. */
export const plans = pgTable("plans", {
  code: planCode("code").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  monthlyPriceCents: integer("monthly_price_cents").notNull(),
  yearlyPriceCents: integer("yearly_price_cents").notNull(),
  limits: jsonb("limits").$type<PlanLimits>().notNull(),
  features: jsonb("features").$type<string[]>().default([]).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  active: boolean("active").default(true).notNull(),
});

export const subscriptionStatus = pgEnum("subscription_status", [
  "TRIALING",
  "ACTIVE",
  "PAST_DUE",
  "CANCELED",
  "UNPAID",
  "INCOMPLETE",
  "INCOMPLETE_EXPIRED",
  "PAUSED",
]);

export const billingInterval = pgEnum("billing_interval", ["MONTH", "YEAR"]);

/** One row per organization. Written only by verified Stripe webhooks (and trial creation at signup). */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .unique()
      .references(() => organizations.id, { onDelete: "cascade" }),
    planCode: planCode("plan_code").notNull(),
    status: subscriptionStatus("status").notNull(),
    interval: billingInterval("interval").default("MONTH").notNull(),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    stripePriceId: text("stripe_price_id"),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    // Monotonic guard so an older webhook can't overwrite newer state.
    lastEventCreated: integer("last_event_created"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("subscriptions_stripe_customer_uidx").on(t.stripeCustomerId),
    uniqueIndex("subscriptions_stripe_sub_uidx").on(t.stripeSubscriptionId),
  ],
);

export const invoiceStatus = pgEnum("invoice_status", ["DRAFT", "OPEN", "PAID", "VOID", "UNCOLLECTIBLE"]);

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    stripeInvoiceId: text("stripe_invoice_id").notNull().unique(),
    number: text("number"),
    status: invoiceStatus("status").notNull(),
    amountDueCents: integer("amount_due_cents").notNull(),
    amountPaidCents: integer("amount_paid_cents").default(0).notNull(),
    currency: text("currency").default("usd").notNull(),
    hostedInvoiceUrl: text("hosted_invoice_url"),
    invoicePdfUrl: text("invoice_pdf_url"),
    periodStart: timestamp("period_start", { withTimezone: true }),
    periodEnd: timestamp("period_end", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("invoices_org_idx").on(t.organizationId, t.createdAt)],
);

export const usageMetric = pgEnum("usage_metric", ["SMS_SENT", "SMS_RECEIVED", "AI_CONVERSATION", "AI_TOKENS", "CALLS"]);

/** Monthly usage counters per org. Period is "YYYY-MM". */
export const usageRecords = pgTable(
  "usage_records",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    period: text("period").notNull(),
    metric: usageMetric("metric").notNull(),
    quantity: integer("quantity").default(0).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("usage_org_period_metric_uidx").on(t.organizationId, t.period, t.metric)],
);
