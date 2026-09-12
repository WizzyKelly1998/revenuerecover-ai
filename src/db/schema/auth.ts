import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, softDelete, timestamps } from "./_common";

export const users = pgTable(
  "users",
  {
    id: id(),
    email: text("email").notNull(),
    // argon2id hash. Never selected by default — see src/lib/auth/users.ts.
    // NULL for accounts created through Google sign-in that never set a password.
    passwordHash: text("password_hash"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    phone: text("phone"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    mfaEnabled: boolean("mfa_enabled").default(false).notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    failedLoginCount: integer("failed_login_count").default(0).notNull(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
    // Default organization shown after login (user may belong to several).
    defaultOrganizationId: uuid("default_organization_id"),
    notificationPreferences: jsonb("notification_preferences")
      .$type<{ email: boolean; sms: boolean; inApp: boolean }>()
      .default({ email: true, sms: true, inApp: true })
      .notNull(),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("users_email_lower_idx").on(t.email)],
);

/** External identity providers linked to a user (currently Google). One row per provider account. */
export const oauthAccounts = pgTable(
  "oauth_accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    // The provider's stable subject id (Google `sub`) — never the email, which can change.
    providerAccountId: text("provider_account_id").notNull(),
    email: text("email"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("oauth_accounts_provider_account_idx").on(t.provider, t.providerAccountId), index("oauth_accounts_user_idx").on(t.userId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // sha256(token). The raw token lives only in the cookie.
    tokenHash: text("token_hash").notNull().unique(),
    // Organization the session is currently acting in. Must be one of the user's memberships.
    activeOrganizationId: uuid("active_organization_id"),
    ipAddress: text("ip_address"),
    userAgentHash: text("user_agent_hash"),
    mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp("absolute_expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
);

export const tokenPurpose = pgEnum("token_purpose", ["EMAIL_VERIFY", "PASSWORD_RESET", "INVITE", "MFA_LOGIN"]);

/** Single-use tokens (email verification, password reset, invitations, pending-MFA login). */
export const oneTimeTokens = pgTable(
  "one_time_tokens",
  {
    id: id(),
    purpose: tokenPurpose("purpose").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    email: text("email"),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("ott_user_purpose_idx").on(t.userId, t.purpose)],
);

export const mfaSecrets = pgTable("mfa_secrets", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  // AES-256-GCM encrypted TOTP secret (see src/lib/crypto.ts)
  encryptedSecret: text("encrypted_secret").notNull(),
  // sha256 hashes of single-use recovery codes
  recoveryCodeHashes: jsonb("recovery_code_hashes").$type<string[]>().default([]).notNull(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: id(),
    email: text("email").notNull(),
    ipAddress: text("ip_address"),
    success: boolean("success").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("login_attempts_email_idx").on(t.email, t.createdAt), index("login_attempts_ip_idx").on(t.ipAddress, t.createdAt)],
);

export const securityEventSeverity = pgEnum("security_event_severity", ["INFO", "WARN", "CRITICAL"]);

/** Platform-wide security signal log (suspicious logins, prompt-injection attempts, webhook forgeries...). */
export const securityEvents = pgTable(
  "security_events",
  {
    id: id(),
    severity: securityEventSeverity("severity").notNull(),
    type: text("type").notNull(),
    organizationId: uuid("organization_id"),
    userId: uuid("user_id"),
    ipAddress: text("ip_address"),
    details: jsonb("details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("security_events_created_idx").on(t.createdAt), index("security_events_org_idx").on(t.organizationId, t.createdAt)],
);
