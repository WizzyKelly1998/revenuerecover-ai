import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_common";
import { users } from "./auth";
import { contacts, leads } from "./crm";
import { organizations } from "./organizations";

export const appointmentStatus = pgEnum("appointment_status", [
  "PROPOSED", // AI proposed slots; customer has not picked
  "PENDING_CONFIRMATION", // customer picked; awaiting calendar/business confirmation
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "RESCHEDULED",
]);

export const appointments = pgTable(
  "appointments",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id, { onDelete: "set null" }),
    status: appointmentStatus("status").default("PENDING_CONFIRMATION").notNull(),
    title: text("title").notNull(),
    serviceType: text("service_type"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    location: text("location"),
    notes: text("notes"),
    // Calendar adapter bookkeeping
    calendarProvider: text("calendar_provider").default("internal").notNull(),
    calendarEventId: text("calendar_event_id"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancellationReason: text("cancellation_reason"),
    rescheduledFromId: uuid("rescheduled_from_id"),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    createdBy: text("created_by").default("USER").notNull(), // USER | AI | API
    ...timestamps(),
  },
  (t) => [
    index("appointments_org_start_idx").on(t.organizationId, t.startsAt),
    index("appointments_org_status_idx").on(t.organizationId, t.status),
    index("appointments_lead_idx").on(t.leadId),
  ],
);

export const estimateStatus = pgEnum("estimate_status", ["DRAFT", "SENT", "VIEWED", "ACCEPTED", "DECLINED", "EXPIRED"]);

export const estimates = pgTable(
  "estimates",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    status: estimateStatus("status").default("DRAFT").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    amountCents: integer("amount_cents").notNull(),
    lineItems: jsonb("line_items").$type<Array<{ description: string; amountCents: number }>>().default([]).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    viewedAt: timestamp("viewed_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    declinedAt: timestamp("declined_at", { withTimezone: true }),
    declineReason: text("decline_reason"),
    // Follow-up sequence chosen for this estimate (days after sent). Business-controlled.
    followUpSchedule: jsonb("follow_up_schedule").$type<number[]>().default([2, 5, 10, 21]).notNull(),
    followUpsSent: integer("follow_ups_sent").default(0).notNull(),
    lastFollowUpAt: timestamp("last_follow_up_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("estimates_org_status_idx").on(t.organizationId, t.status, t.sentAt),
    index("estimates_lead_idx").on(t.leadId),
  ],
);
