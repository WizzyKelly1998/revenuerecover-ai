import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_common";
import { users } from "./auth";
import { leads } from "./crm";
import { conversations } from "./messaging";
import { organizations } from "./organizations";

export const automationTrigger = pgEnum("automation_trigger", [
  "MISSED_CALL",
  "NEW_LEAD",
  "INBOUND_SMS",
  "NO_RESPONSE",
  "ESTIMATE_SENT",
  "ESTIMATE_NOT_ACCEPTED",
  "APPOINTMENT_CREATED",
  "APPOINTMENT_MISSED",
]);

export type AutomationAction =
  | { type: "SEND_SMS"; template: string; delayMinutes?: number }
  | { type: "SEND_EMAIL"; subject: string; template: string; delayMinutes?: number }
  | { type: "NOTIFY_USER"; userId?: string; roles?: Array<"OWNER" | "ADMIN" | "MANAGER" | "EMPLOYEE">; message: string }
  | { type: "ASSIGN_LEAD"; userId: string }
  | { type: "CREATE_TASK"; title: string; assignToUserId?: string; dueInHours?: number }
  | { type: "SCHEDULE_FOLLOWUP"; days: number[]; template: string; cancelOnReply: boolean }
  | { type: "PAUSE_AI" }
  | { type: "START_AI" }
  | { type: "ESCALATE"; reason: string };

export type AutomationConditions = {
  onlyOutsideBusinessHours?: boolean;
  onlyDuringBusinessHours?: boolean;
  leadSources?: string[];
  minEstimateCents?: number;
};

export const automations = pgTable(
  "automations",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    trigger: automationTrigger("trigger").notNull(),
    conditions: jsonb("conditions").$type<AutomationConditions>().default({}).notNull(),
    actions: jsonb("actions").$type<AutomationAction[]>().default([]).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    isSystem: boolean("is_system").default(false).notNull(), // created by onboarding defaults
    runCount: integer("run_count").default(0).notNull(),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [index("automations_org_trigger_idx").on(t.organizationId, t.trigger, t.enabled)],
);

export const executionStatus = pgEnum("execution_status", ["RUNNING", "COMPLETED", "FAILED", "SKIPPED"]);

export const automationExecutions = pgTable(
  "automation_executions",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    // Deterministic per trigger occurrence, e.g. "missed_call:<callId>".
    triggerKey: text("trigger_key").notNull(),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    status: executionStatus("status").default("RUNNING").notNull(),
    log: jsonb("log").$type<Array<{ at: string; step: string; ok: boolean; detail?: string }>>().default([]).notNull(),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("automation_exec_uidx").on(t.automationId, t.triggerKey),
    index("automation_exec_org_idx").on(t.organizationId, t.startedAt),
  ],
);

export const followUpStatus = pgEnum("follow_up_status", ["PENDING", "SENT", "CANCELLED", "FAILED"]);

/** Delayed sequence steps (Day 2 / 5 / 10 / 21). Cancelled when the customer replies. */
export const scheduledFollowUps = pgTable(
  "scheduled_follow_ups",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
    estimateId: uuid("estimate_id"),
    automationExecutionId: uuid("automation_execution_id").references(() => automationExecutions.id, { onDelete: "set null" }),
    stepIndex: integer("step_index").notNull(),
    template: text("template").notNull(),
    cancelOnReply: boolean("cancel_on_reply").default(true).notNull(),
    runAt: timestamp("run_at", { withTimezone: true }).notNull(),
    status: followUpStatus("status").default("PENDING").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    cancelledReason: text("cancelled_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("follow_ups_due_idx").on(t.status, t.runAt),
    index("follow_ups_conversation_idx").on(t.conversationId, t.status),
    index("follow_ups_estimate_idx").on(t.estimateId, t.status),
  ],
);

export const jobStatus = pgEnum("job_status", ["PENDING", "RUNNING", "COMPLETED", "FAILED", "DEAD"]);

/** Postgres-backed job queue consumed by src/worker with FOR UPDATE SKIP LOCKED. */
export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    organizationId: uuid("organization_id"),
    idempotencyKey: text("idempotency_key").unique(),
    status: jobStatus("status").default("PENDING").notNull(),
    priority: integer("priority").default(0).notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(5).notNull(),
    timeoutMs: integer("timeout_ms").default(60_000).notNull(),
    runAt: timestamp("run_at", { withTimezone: true }).defaultNow().notNull(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    lastError: text("last_error"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("jobs_ready_idx").on(t.status, t.runAt, t.priority), index("jobs_org_idx").on(t.organizationId, t.createdAt)],
);

export const taskStatus = pgEnum("task_status", ["OPEN", "DONE", "CANCELLED"]);

/** Human to-dos created by automations or users ("Call back John about the furnace"). */
export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    status: taskStatus("status").default("OPEN").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [index("tasks_org_status_idx").on(t.organizationId, t.status, t.dueAt)],
);
