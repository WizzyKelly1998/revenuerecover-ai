import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, softDelete, timestamps } from "./_common";
import { users } from "./auth";

export const industry = pgEnum("industry", [
  "HVAC",
  "PLUMBING",
  "ROOFING",
  "ELECTRICAL",
  "LANDSCAPING",
  "REMODELING",
  "OTHER_HOME_SERVICE",
]);

export type BusinessHours = Record<
  "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun",
  { open: string; close: string; closed: boolean }
>;

export const organizations = pgTable(
  "organizations",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    industry: industry("industry").default("OTHER_HOME_SERVICE").notNull(),
    website: text("website"),
    email: text("email"),
    // The owner's real phone the business number forwards to.
    forwardingPhone: text("forwarding_phone"),
    timezone: text("timezone").default("America/New_York").notNull(),
    addressLine1: text("address_line1"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    serviceArea: jsonb("service_area").$type<{ radiusMiles?: number; zipCodes?: string[]; cities?: string[] }>(),
    businessHours: jsonb("business_hours").$type<BusinessHours>(),
    emergencyAvailable: boolean("emergency_available").default(false).notNull(),
    // Demo orgs are pinned to simulated providers and never reach Twilio/Stripe/Anthropic.
    isDemo: boolean("is_demo").default(false).notNull(),
    onboardingStep: integer("onboarding_step").default(0).notNull(),
    onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
    // Privacy
    dataRetentionDays: integer("data_retention_days").default(365).notNull(),
    deletionRequestedAt: timestamp("deletion_requested_at", { withTimezone: true }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("organizations_slug_idx").on(t.slug)],
);

export const role = pgEnum("role", ["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"]);

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: role("role").notNull(),
    title: text("title"),
    // Employees can receive lead notifications by SMS
    notifySms: boolean("notify_sms").default(true).notNull(),
    notifyEmail: boolean("notify_email").default(true).notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("memberships_org_user_uidx").on(t.organizationId, t.userId), index("memberships_user_idx").on(t.userId)],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: role("role").notNull(),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("invitations_org_idx").on(t.organizationId)],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // sha256 of the key. Prefix (first 8 chars) is shown in the UI for identification.
    keyHash: text("key_hash").notNull().unique(),
    prefix: text("prefix").notNull(),
    scopes: jsonb("scopes").$type<string[]>().default([]).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("api_keys_org_idx").on(t.organizationId)],
);
