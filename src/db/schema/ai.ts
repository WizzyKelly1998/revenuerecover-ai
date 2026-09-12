import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_common";
import { conversations } from "./messaging";
import { organizations } from "./organizations";

export const aiTone = pgEnum("ai_tone", ["FRIENDLY", "PROFESSIONAL", "DIRECT", "WARM"]);

export type EscalationRules = {
  onPricingQuestions: boolean;
  onEmergency: boolean;
  onComplaint: boolean;
  onUnknownQuestion: boolean;
  keywords: string[];
};

export type BookingRules = {
  aiCanProposeSlots: boolean;
  slotDurationMinutes: number;
  leadTimeHours: number;
  maxDaysOut: number;
  requireHumanConfirmation: boolean;
};

export const aiConfigurations = pgTable("ai_configurations", {
  id: id(),
  organizationId: uuid("organization_id")
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").default(true).notNull(),
  agentName: text("agent_name").default("Assistant").notNull(),
  tone: aiTone("tone").default("FRIENDLY").notNull(),
  greetingTemplate: text("greeting_template")
    .default("Hi{{#firstName}} {{firstName}}{{/firstName}}, this is {{businessName}}. Sorry we missed your call! How can we help you today?")
    .notNull(),
  // Free-text pricing guidance the AI may quote from (e.g. "Diagnostic visit $89–$129").
  pricingGuidance: text("pricing_guidance"),
  // Claims the AI must never make, beyond platform defaults.
  prohibitedClaims: jsonb("prohibited_claims").$type<string[]>().default([]).notNull(),
  escalationRules: jsonb("escalation_rules")
    .$type<EscalationRules>()
    .default({ onPricingQuestions: false, onEmergency: true, onComplaint: true, onUnknownQuestion: true, keywords: [] })
    .notNull(),
  bookingRules: jsonb("booking_rules")
    .$type<BookingRules>()
    .default({ aiCanProposeSlots: true, slotDurationMinutes: 120, leadTimeHours: 4, maxDaysOut: 14, requireHumanConfirmation: true })
    .notNull(),
  // Questions the AI should try to answer during qualification (ordered).
  qualificationQuestions: jsonb("qualification_questions")
    .$type<string[]>()
    .default(["What service do you need?", "What is the address for the job?", "Is this urgent?"])
    .notNull(),
  maxAiTurns: integer("max_ai_turns").default(25).notNull(),
  quietHoursStart: text("quiet_hours_start"), // "21:00" local — no outbound SMS after this
  quietHoursEnd: text("quiet_hours_end"), // "08:00"
  respectQuietHours: boolean("respect_quiet_hours").default(true).notNull(),
  allowedUrls: jsonb("allowed_urls").$type<string[]>().default([]).notNull(),
  ...timestamps(),
});

export const knowledgeEntryType = pgEnum("knowledge_entry_type", ["FAQ", "SERVICE", "PRICING", "SERVICE_AREA", "POLICY", "BUSINESS_INFO"]);

export const knowledgeEntries = pgTable(
  "knowledge_entries",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    type: knowledgeEntryType("type").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    // For PRICING entries: a range the AI is allowed to quote.
    priceMinCents: integer("price_min_cents"),
    priceMaxCents: integer("price_max_cents"),
    enabled: boolean("enabled").default(true).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...timestamps(),
  },
  (t) => [index("knowledge_entries_org_idx").on(t.organizationId, t.type)],
);

export const knowledgeDocumentStatus = pgEnum("knowledge_document_status", ["PROCESSING", "READY", "FAILED"]);

export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    status: knowledgeDocumentStatus("status").default("PROCESSING").notNull(),
    // Extracted plain text, chunked by the worker.
    extractedText: text("extracted_text"),
    chunks: jsonb("chunks").$type<string[]>().default([]).notNull(),
    error: text("error"),
    ...timestamps(),
  },
  (t) => [index("knowledge_documents_org_idx").on(t.organizationId)],
);

export const aiUsageRecords = pgTable(
  "ai_usage_records",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").default(0).notNull(),
    outputTokens: integer("output_tokens").default(0).notNull(),
    latencyMs: integer("latency_ms"),
    toolCalls: integer("tool_calls").default(0).notNull(),
    outcome: text("outcome").notNull(), // replied | handoff | blocked | error
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("ai_usage_org_created_idx").on(t.organizationId, t.createdAt)],
);
