import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, softDelete, timestamps } from "./_common";
import { users } from "./auth";
import { organizations } from "./organizations";

/** A person the business talks to. One contact per (org, phone). */
export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    phoneE164: text("phone_e164").notNull(),
    email: text("email"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    addressLine1: text("address_line1"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    // SMS consent / opt-out (TCPA). Source is recorded for audit.
    smsOptOutAt: timestamp("sms_opt_out_at", { withTimezone: true }),
    smsConsentAt: timestamp("sms_consent_at", { withTimezone: true }),
    smsConsentSource: text("sms_consent_source"),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex("contacts_org_phone_uidx").on(t.organizationId, t.phoneE164),
    index("contacts_org_name_idx").on(t.organizationId, t.lastName, t.firstName),
  ],
);

export const leadStatus = pgEnum("lead_status", [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "APPOINTMENT_BOOKED",
  "ESTIMATE_SENT",
  "WON",
  "LOST",
  "DO_NOT_CONTACT",
]);

export const leadPriority = pgEnum("lead_priority", ["LOW", "NORMAL", "HIGH", "URGENT"]);

export const leadSource = pgEnum("lead_source", [
  "MISSED_CALL",
  "INBOUND_SMS",
  "WEB_FORM",
  "MANUAL",
  "API",
  "IMPORT",
  "REFERRAL",
  "OTHER",
]);

export const leads = pgTable(
  "leads",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    status: leadStatus("status").default("NEW").notNull(),
    priority: leadPriority("priority").default("NORMAL").notNull(),
    source: leadSource("source").default("OTHER").notNull(),
    serviceRequested: text("service_requested"),
    problemDescription: text("problem_description"),
    location: text("location"),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id, { onDelete: "set null" }),
    notes: text("notes"),
    // Money in cents.
    estimatedValueCents: integer("estimated_value_cents"),
    recoveredValueCents: integer("recovered_value_cents"),
    isEmergency: boolean("is_emergency").default(false).notNull(),
    lastContactAt: timestamp("last_contact_at", { withTimezone: true }),
    nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
    wonAt: timestamp("won_at", { withTimezone: true }),
    lostAt: timestamp("lost_at", { withTimezone: true }),
    lostReason: text("lost_reason"),
    // Free-form structured details collected by the AI (e.g. { systemAge: "12 years" }).
    details: jsonb("details").$type<Record<string, string>>().default({}).notNull(),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    index("leads_org_status_idx").on(t.organizationId, t.status, t.createdAt),
    index("leads_org_contact_idx").on(t.organizationId, t.contactId),
    index("leads_org_assigned_idx").on(t.organizationId, t.assignedToUserId),
    index("leads_org_followup_idx").on(t.organizationId, t.nextFollowUpAt),
  ],
);

export const leadActivityType = pgEnum("lead_activity_type", [
  "CREATED",
  "STATUS_CHANGED",
  "NOTE",
  "CALL",
  "SMS",
  "EMAIL",
  "AI_QUALIFIED",
  "AI_HANDOFF",
  "APPOINTMENT",
  "ESTIMATE",
  "ASSIGNED",
  "AUTOMATION",
  "SYSTEM",
]);

/** Timeline entries shown on the lead detail page. */
export const leadActivities = pgTable(
  "lead_activities",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    type: leadActivityType("type").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorLabel: text("actor_label"), // "AI", "System", "Twilio"...
    summary: text("summary").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("lead_activities_lead_idx").on(t.leadId, t.createdAt)],
);
