import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_common";
import { users } from "./auth";
import { organizations } from "./organizations";

export const webhookEventStatus = pgEnum("webhook_event_status", ["RECEIVED", "PROCESSED", "FAILED", "IGNORED"]);

/** Idempotency + audit for every inbound provider webhook. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: text("provider").notNull(), // twilio | stripe
    externalId: text("external_id").notNull(), // MessageSid/CallSid+status, Stripe event id
    eventType: text("event_type").notNull(),
    organizationId: uuid("organization_id"),
    status: webhookEventStatus("status").default("RECEIVED").notNull(),
    // Sanitised payload (no signatures, no secrets)
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    error: text("error"),
    attempts: integer("attempts").default(0).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("webhook_events_provider_ext_uidx").on(t.provider, t.externalId),
    index("webhook_events_status_idx").on(t.status, t.receivedAt),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorLabel: text("actor_label"),
    action: text("action").notNull(), // e.g. auth.login, team.role_changed
    resourceType: text("resource_type"),
    resourceId: text("resource_id"),
    ipAddress: text("ip_address"),
    userAgentHash: text("user_agent_hash"),
    result: text("result").default("success").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("audit_logs_org_created_idx").on(t.organizationId, t.createdAt), index("audit_logs_actor_idx").on(t.actorUserId, t.createdAt)],
);

export const notificationType = pgEnum("notification_type", [
  "NEW_LEAD",
  "MISSED_CALL",
  "HUMAN_NEEDED",
  "APPOINTMENT",
  "ESTIMATE",
  "BILLING",
  "SYSTEM",
  "SECURITY",
]);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: notificationType("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    href: text("href"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt, t.createdAt)],
);

export const integrationKind = pgEnum("integration_kind", ["OUTBOUND_WEBHOOK", "CALENDAR", "FSM", "ZAPIER"]);
export const integrationStatus = pgEnum("integration_status", ["ACTIVE", "SETUP_REQUIRED", "DISABLED", "ERROR"]);

/** Tenant-level integrations (outbound webhooks, future FSM connectors). Secrets are encrypted. */
export const integrations = pgTable(
  "integrations",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: integrationKind("kind").notNull(),
    name: text("name").notNull(),
    status: integrationStatus("status").default("SETUP_REQUIRED").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
    encryptedSecret: text("encrypted_secret"),
    secretLast4: text("secret_last4"),
    lastError: text("last_error"),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [index("integrations_org_idx").on(t.organizationId, t.kind)],
);

// ---------------------------------------------------------------------------------------------
// Platform admin realm — completely separate from customer users.
// ---------------------------------------------------------------------------------------------

export const adminRole = pgEnum("admin_role", ["SUPER_ADMIN", "SUPPORT", "READ_ONLY"]);

export const adminUsers = pgTable("admin_users", {
  id: id(),
  email: text("email").notNull().unique(),
  // NULL while an invitation is pending (the invitee sets a password when accepting).
  passwordHash: text("password_hash"),
  name: text("name").notNull(),
  role: adminRole("role").default("SUPPORT").notNull(),
  // Invitation flow: sha256(token) + expiry; cleared on accept.
  inviteTokenHash: text("invite_token_hash"),
  inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }),
  invitedByAdminId: uuid("invited_by_admin_id"),
  // MFA is mandatory; login cannot complete until confirmed.
  mfaEncryptedSecret: text("mfa_encrypted_secret"),
  mfaConfirmedAt: timestamp("mfa_confirmed_at", { withTimezone: true }),
  mfaRecoveryCodeHashes: jsonb("mfa_recovery_code_hashes").$type<string[]>().default([]).notNull(),
  active: boolean("active").default(true).notNull(),
  failedLoginCount: integer("failed_login_count").default(0).notNull(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  ...timestamps(),
});

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: id(),
    adminUserId: uuid("admin_user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgentHash: text("user_agent_hash"),
    mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("admin_sessions_admin_idx").on(t.adminUserId)],
);

/** Append-only. Production DB role should have no UPDATE/DELETE on this table. */
export const adminAuditLogs = pgTable(
  "admin_audit_logs",
  {
    id: id(),
    adminUserId: uuid("admin_user_id").references(() => adminUsers.id, { onDelete: "set null" }),
    adminEmail: text("admin_email").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    ipAddress: text("ip_address"),
    result: text("result").default("success").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("admin_audit_created_idx").on(t.createdAt)],
);

export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  description: text("description"),
  enabled: boolean("enabled").default(false).notNull(),
  // Optional per-org overrides: { "<orgId>": true }
  overrides: jsonb("overrides").$type<Record<string, boolean>>().default({}).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedByAdminId: uuid("updated_by_admin_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Coarse latency/error samples for the admin health view. Sampled, not every request. */
export const requestMetrics = pgTable(
  "request_metrics",
  {
    id: id(),
    route: text("route").notNull(),
    method: text("method").notNull(),
    statusCode: integer("status_code").notNull(),
    durationMs: integer("duration_ms").notNull(),
    organizationId: uuid("organization_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("request_metrics_created_idx").on(t.createdAt)],
);
