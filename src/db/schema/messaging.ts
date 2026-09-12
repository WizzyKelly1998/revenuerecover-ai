import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_common";
import { users } from "./auth";
import { contacts, leads } from "./crm";
import { organizations } from "./organizations";

export const phoneNumberProvider = pgEnum("phone_number_provider", ["TWILIO", "SIMULATED"]);
export const phoneNumberStatus = pgEnum("phone_number_status", ["ACTIVE", "PENDING", "RELEASED", "SETUP_REQUIRED"]);

/** A business number owned by exactly one organization. Calls to it forward to the owner's real phone. */
export const phoneNumbers = pgTable(
  "phone_numbers",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    e164: text("e164").notNull().unique(),
    friendlyName: text("friendly_name"),
    provider: phoneNumberProvider("provider").notNull(),
    providerSid: text("provider_sid"),
    status: phoneNumberStatus("status").default("PENDING").notNull(),
    forwardingPhone: text("forwarding_phone"),
    ringTimeoutSeconds: integer("ring_timeout_seconds").default(20).notNull(),
    smsEnabled: boolean("sms_enabled").default(true).notNull(),
    voiceEnabled: boolean("voice_enabled").default(true).notNull(),
    // A2P 10DLC registration state as reported by the provider (informational, drives UI warnings).
    a2pStatus: text("a2p_status"),
    ...timestamps(),
  },
  (t) => [index("phone_numbers_org_idx").on(t.organizationId)],
);

export const callDirection = pgEnum("call_direction", ["INBOUND", "OUTBOUND"]);
export const callStatus = pgEnum("call_status", ["RINGING", "IN_PROGRESS", "ANSWERED", "MISSED", "VOICEMAIL", "FAILED", "BUSY"]);

export const calls = pgTable(
  "calls",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    phoneNumberId: uuid("phone_number_id").references(() => phoneNumbers.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    direction: callDirection("direction").notNull(),
    status: callStatus("status").notNull(),
    fromE164: text("from_e164").notNull(),
    toE164: text("to_e164").notNull(),
    providerCallId: text("provider_call_id"),
    durationSeconds: integer("duration_seconds"),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    recoveryTriggeredAt: timestamp("recovery_triggered_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("calls_org_provider_uidx").on(t.organizationId, t.providerCallId),
    index("calls_org_started_idx").on(t.organizationId, t.startedAt),
    index("calls_org_status_idx").on(t.organizationId, t.status),
  ],
);

export const conversationChannel = pgEnum("conversation_channel", ["SMS", "EMAIL", "WEB"]);
export const conversationHandler = pgEnum("conversation_handler", ["AI", "HUMAN", "PAUSED"]);
export const conversationStatus = pgEnum("conversation_status", ["OPEN", "WAITING_CUSTOMER", "NEEDS_HUMAN", "RESOLVED", "CLOSED"]);

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    phoneNumberId: uuid("phone_number_id").references(() => phoneNumbers.id, { onDelete: "set null" }),
    channel: conversationChannel("channel").default("SMS").notNull(),
    handler: conversationHandler("handler").default("AI").notNull(),
    status: conversationStatus("status").default("OPEN").notNull(),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id, { onDelete: "set null" }),
    aiTurns: integer("ai_turns").default(0).notNull(),
    unreadCount: integer("unread_count").default(0).notNull(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    lastMessagePreview: text("last_message_preview"),
    lastCustomerMessageAt: timestamp("last_customer_message_at", { withTimezone: true }),
    lastBusinessMessageAt: timestamp("last_business_message_at", { withTimezone: true }),
    handoffReason: text("handoff_reason"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    // Short-lived summary maintained by the AI so we don't resend the full history every turn.
    aiSummary: text("ai_summary"),
    ...timestamps(),
  },
  (t) => [
    index("conversations_org_status_idx").on(t.organizationId, t.status, t.lastMessageAt),
    index("conversations_org_contact_idx").on(t.organizationId, t.contactId),
    index("conversations_lead_idx").on(t.leadId),
  ],
);

export const messageDirection = pgEnum("message_direction", ["INBOUND", "OUTBOUND"]);
export const messageSender = pgEnum("message_sender", ["CUSTOMER", "AI", "USER", "SYSTEM"]);
export const messageStatus = pgEnum("message_status", ["QUEUED", "SENT", "DELIVERED", "FAILED", "UNDELIVERED", "RECEIVED", "BLOCKED"]);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    direction: messageDirection("direction").notNull(),
    sender: messageSender("sender").notNull(),
    senderUserId: uuid("sender_user_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    status: messageStatus("status").notNull(),
    providerMessageId: text("provider_message_id"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    // Set when an automation/AI produced it; used for idempotency + analytics.
    sourceKey: text("source_key"),
    segments: integer("segments").default(1).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("messages_org_provider_uidx").on(t.organizationId, t.providerMessageId),
    uniqueIndex("messages_org_source_uidx").on(t.organizationId, t.sourceKey),
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("messages_org_created_idx").on(t.organizationId, t.createdAt),
  ],
);
