import { and, count, desc, eq, gte, ilike, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { consumeRecoveryCode, generateRecoveryCodes, generateTotpSecret, otpauthUri, verifyTotp } from "@/lib/auth/mfa";
import { hashPassword, validatePasswordStrength, verifyPassword } from "@/lib/auth/password";
import { createAdminSession, markAdminSessionMfa, type AdminContext } from "@/lib/auth/admin-session";
import { getPlan } from "@/lib/billing/plans";
import { env, integrationStatus } from "@/lib/env";
import { AppError, badRequest, forbidden, notFound, unauthorized } from "@/lib/errors";
import { queueStats, retryDeadJob } from "@/lib/jobs/queue";
import { rateLimit, RULES } from "@/lib/rate-limit";
import { logger } from "@/lib/observability/logger";
import { randomToken, sha256 } from "@/lib/crypto";
import { sendEmailInBackground } from "@/lib/providers/email";
import { adminInviteEmail, passwordResetEmail } from "@/lib/providers/email/templates";

// ---------------------------------------------------------------------------------------------
// Audit (append-only)
// ---------------------------------------------------------------------------------------------

export async function adminAudit(admin: Pick<AdminContext, "adminId" | "email" | "ipAddress"> | null, action: string, opts: { targetType?: string; targetId?: string; result?: "success" | "failure"; metadata?: Record<string, unknown>; email?: string } = {}) {
  const db = await getDb();
  await db.insert(schema.adminAuditLogs).values({ adminUserId: admin?.adminId ?? null, adminEmail: admin?.email ?? opts.email ?? "unknown", action, targetType: opts.targetType, targetId: opts.targetId, ipAddress: admin?.ipAddress ?? null, result: opts.result ?? "success", metadata: opts.metadata });
}

export function requireAdminRole(admin: AdminContext, roles: AdminContext["role"][]) {
  if (!roles.includes(admin.role)) throw forbidden("Insufficient admin role");
}

// ---------------------------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------------------------

export type AdminLoginResult = { kind: "mfa_setup_required"; token: string; otpauthUrl: string; secret: string } | { kind: "mfa_required"; token: string } | { kind: "ok"; token: string };

export async function adminLogin(input: { email: string; password: string }, meta: { ip: string | null; userAgent: string | null }): Promise<AdminLoginResult> {
  const email = input.email.trim().toLowerCase();
  const rl = await rateLimit(`admin-login:${meta.ip ?? "unknown"}:${email}`, RULES.adminLogin);
  if (!rl.allowed) throw new AppError("RATE_LIMITED", "Too many attempts. Wait 15 minutes.");
  const db = await getDb();
  const admin = await db.query.adminUsers.findFirst({ where: eq(schema.adminUsers.email, email) });
  const generic = unauthorized("Incorrect email or password.");
  if (!admin || !admin.active) {
    await adminAudit(null, "admin.login_failed", { result: "failure", email });
    throw generic;
  }
  if (admin.lockedUntil && admin.lockedUntil > new Date()) throw new AppError("RATE_LIMITED", "Account temporarily locked.");
  // A pending invitation has no password yet; fail exactly like a wrong password.
  if (!admin.passwordHash || !(await verifyPassword(admin.passwordHash, input.password))) {
    const failed = admin.failedLoginCount + 1;
    await db.update(schema.adminUsers).set({ failedLoginCount: failed, lockedUntil: failed >= 5 ? new Date(Date.now() + 30 * 60_000) : null }).where(eq(schema.adminUsers.id, admin.id));
    await adminAudit({ adminId: admin.id, email, ipAddress: meta.ip }, "admin.login_failed", { result: "failure" });
    throw generic;
  }
  await db.update(schema.adminUsers).set({ failedLoginCount: 0, lockedUntil: null }).where(eq(schema.adminUsers.id, admin.id));
  // Session exists but is NOT mfa-verified until the code is confirmed. Admin routes require mfaVerified.
  const { token } = await createAdminSession({ adminUserId: admin.id, ipAddress: meta.ip, userAgent: meta.userAgent, mfaVerified: false });
  if (!admin.mfaConfirmedAt) {
    const { encrypted, base32 } = generateTotpSecret();
    await db.update(schema.adminUsers).set({ mfaEncryptedSecret: encrypted }).where(eq(schema.adminUsers.id, admin.id));
    await adminAudit({ adminId: admin.id, email, ipAddress: meta.ip }, "admin.login_password_ok", { metadata: { mfa: "setup_required" } });
    return { kind: "mfa_setup_required", token, otpauthUrl: otpauthUri(base32, `${env().APP_NAME} Admin: ${email}`), secret: base32 };
  }
  await adminAudit({ adminId: admin.id, email, ipAddress: meta.ip }, "admin.login_password_ok");
  return { kind: "mfa_required", token };
}

export async function adminVerifyMfa(admin: AdminContext, code: string): Promise<{ recoveryCodes?: string[] }> {
  const rl = await rateLimit(`admin-mfa:${admin.adminId}`, RULES.mfaVerify);
  if (!rl.allowed) throw new AppError("RATE_LIMITED", "Too many code attempts.");
  const db = await getDb();
  const row = await db.query.adminUsers.findFirst({ where: eq(schema.adminUsers.id, admin.adminId) });
  if (!row?.mfaEncryptedSecret) throw badRequest("MFA is not initialised");
  let ok = verifyTotp(row.mfaEncryptedSecret, code);
  if (!ok && row.mfaConfirmedAt) {
    const remaining = consumeRecoveryCode(row.mfaRecoveryCodeHashes, code);
    if (remaining) {
      ok = true;
      await db.update(schema.adminUsers).set({ mfaRecoveryCodeHashes: remaining }).where(eq(schema.adminUsers.id, row.id));
    }
  }
  if (!ok) {
    await adminAudit(admin, "admin.mfa_failed", { result: "failure" });
    throw unauthorized("That code is not valid.");
  }
  let recoveryCodes: string[] | undefined;
  if (!row.mfaConfirmedAt) {
    const { plain, hashes } = generateRecoveryCodes();
    recoveryCodes = plain;
    await db.update(schema.adminUsers).set({ mfaConfirmedAt: new Date(), mfaRecoveryCodeHashes: hashes }).where(eq(schema.adminUsers.id, row.id));
    await adminAudit(admin, "admin.mfa_enrolled");
  }
  await markAdminSessionMfa(admin.sessionId);
  await db.update(schema.adminUsers).set({ lastLoginAt: new Date() }).where(eq(schema.adminUsers.id, row.id));
  await adminAudit(admin, "admin.login");
  return { recoveryCodes };
}

export async function createAdminUser(input: { email: string; password: string; name: string; role: AdminContext["role"] }) {
  const weak = validatePasswordStrength(input.password);
  if (weak) throw badRequest(weak);
  const db = await getDb();
  const [row] = await db.insert(schema.adminUsers).values({ email: input.email.trim().toLowerCase(), passwordHash: await hashPassword(input.password), name: input.name, role: input.role }).returning({ id: schema.adminUsers.id, email: schema.adminUsers.email });
  return row;
}

// ---------------------------------------------------------------------------------------------
// Admin team: invitations, roles, deactivation, MFA reset (SUPER_ADMIN only)
// ---------------------------------------------------------------------------------------------

const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

export function roleLabel(role: AdminContext["role"]): string {
  return role === "SUPER_ADMIN" ? "Owner" : role === "SUPPORT" ? "Support" : "Read only";
}

export async function adminListAdmins() {
  const db = await getDb();
  const rows = await db.query.adminUsers.findMany({ orderBy: [desc(schema.adminUsers.createdAt)] });
  const now = Date.now();
  return rows.map((a) => ({
    id: a.id,
    email: a.email,
    name: a.name,
    role: a.role,
    active: a.active,
    mfaEnrolled: Boolean(a.mfaConfirmedAt),
    lastLoginAt: a.lastLoginAt,
    createdAt: a.createdAt,
    status: !a.active ? "deactivated" : !a.passwordHash ? (a.inviteExpiresAt && a.inviteExpiresAt.getTime() > now ? "invited" : "invite_expired") : a.mfaConfirmedAt ? "active" : "mfa_pending",
  }));
}

async function assertAnotherActiveOwner(excludingId: string) {
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.adminUsers)
    .where(and(eq(schema.adminUsers.role, "SUPER_ADMIN"), eq(schema.adminUsers.active, true), sql`${schema.adminUsers.id} <> ${excludingId}`, sql`${schema.adminUsers.passwordHash} is not null`));
  if (n === 0) throw badRequest("There must always be at least one other active owner (super admin).");
}

/** Invite a staff member. Returns the accept URL so it can be shared directly when email is not configured. */
export async function adminInvite(admin: AdminContext, input: { email: string; name: string; role: AdminContext["role"] }): Promise<{ id: string; email: string; inviteUrl: string; expiresAt: Date }> {
  requireAdminRole(admin, ["SUPER_ADMIN"]);
  const email = input.email.trim().toLowerCase();
  const db = await getDb();
  const existing = await db.query.adminUsers.findFirst({ where: eq(schema.adminUsers.email, email) });
  if (existing?.passwordHash) throw badRequest("That person already has an admin account.");
  const raw = randomToken(32);
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  const values = { email, name: input.name.trim(), role: input.role, passwordHash: null, active: true, inviteTokenHash: sha256(raw), inviteExpiresAt: expiresAt, invitedByAdminId: admin.adminId, updatedAt: new Date() };
  const [row] = existing
    ? await db.update(schema.adminUsers).set(values).where(eq(schema.adminUsers.id, existing.id)).returning({ id: schema.adminUsers.id })
    : await db.insert(schema.adminUsers).values(values).returning({ id: schema.adminUsers.id });
  const inviteUrl = `${env().APP_URL}/ops/accept-invite?token=${raw}`;
  sendEmailInBackground(adminInviteEmail(email, input.name.trim(), admin.name, roleLabel(input.role), inviteUrl));
  await adminAudit(admin, existing ? "admin.invite_resent" : "admin.invited", { targetType: "admin_user", targetId: row.id, metadata: { email, role: input.role } });
  return { id: row.id, email, inviteUrl, expiresAt };
}

export async function adminResendInvite(admin: AdminContext, id: string) {
  requireAdminRole(admin, ["SUPER_ADMIN"]);
  const db = await getDb();
  const row = await db.query.adminUsers.findFirst({ where: eq(schema.adminUsers.id, id) });
  if (!row) throw notFound();
  if (row.passwordHash) throw badRequest("This admin has already accepted their invitation.");
  return adminInvite(admin, { email: row.email, name: row.name, role: row.role });
}

/** Public: the invitee chooses a password. MFA enrolment happens on their first sign-in. */
export async function adminAcceptInvite(rawToken: string, password: string, meta: { ip: string | null }): Promise<{ email: string }> {
  const weak = validatePasswordStrength(password);
  if (weak) throw badRequest(weak);
  const db = await getDb();
  const now = new Date();
  const row = await db.query.adminUsers.findFirst({ where: and(eq(schema.adminUsers.inviteTokenHash, sha256(rawToken)), eq(schema.adminUsers.active, true)) });
  if (!row || !row.inviteExpiresAt || row.inviteExpiresAt < now) throw badRequest("This invitation is invalid or has expired. Ask the owner to send a new one.");
  await db.update(schema.adminUsers).set({ passwordHash: await hashPassword(password), inviteTokenHash: null, inviteExpiresAt: null, updatedAt: now }).where(eq(schema.adminUsers.id, row.id));
  await adminAudit({ adminId: row.id, email: row.email, ipAddress: meta.ip }, "admin.invite_accepted", { targetType: "admin_user", targetId: row.id });
  return { email: row.email };
}

export async function adminUpdateAdmin(admin: AdminContext, id: string, input: { role?: AdminContext["role"]; active?: boolean }) {
  requireAdminRole(admin, ["SUPER_ADMIN"]);
  const db = await getDb();
  const row = await db.query.adminUsers.findFirst({ where: eq(schema.adminUsers.id, id) });
  if (!row) throw notFound();
  const demoting = input.role !== undefined && input.role !== "SUPER_ADMIN" && row.role === "SUPER_ADMIN";
  const deactivating = input.active === false && row.active;
  if (row.id === admin.adminId && (demoting || deactivating)) throw badRequest("You cannot demote or deactivate your own account. Ask another owner.");
  if (row.role === "SUPER_ADMIN" && (demoting || deactivating)) await assertAnotherActiveOwner(row.id);
  await db
    .update(schema.adminUsers)
    .set({ ...(input.role !== undefined ? { role: input.role } : {}), ...(input.active !== undefined ? { active: input.active } : {}), updatedAt: new Date() })
    .where(eq(schema.adminUsers.id, id));
  if (input.active === false) await db.update(schema.adminSessions).set({ revokedAt: new Date() }).where(and(eq(schema.adminSessions.adminUserId, id), isNull(schema.adminSessions.revokedAt)));
  await adminAudit(admin, "admin.admin_updated", { targetType: "admin_user", targetId: id, metadata: input });
}

/** Lost phone: clears MFA so the person re-enrols on next sign-in. Their sessions are revoked. */
export async function adminResetMfa(admin: AdminContext, id: string) {
  requireAdminRole(admin, ["SUPER_ADMIN"]);
  const db = await getDb();
  const row = await db.query.adminUsers.findFirst({ where: eq(schema.adminUsers.id, id), columns: { id: true } });
  if (!row) throw notFound();
  await db.update(schema.adminUsers).set({ mfaEncryptedSecret: null, mfaConfirmedAt: null, mfaRecoveryCodeHashes: [], updatedAt: new Date() }).where(eq(schema.adminUsers.id, id));
  await db.update(schema.adminSessions).set({ revokedAt: new Date() }).where(and(eq(schema.adminSessions.adminUserId, id), isNull(schema.adminSessions.revokedAt)));
  await adminAudit(admin, "admin.mfa_reset", { targetType: "admin_user", targetId: id });
}

/**
 * Owner-only: issue a password-reset link for a customer and hand it back to the admin. Exists for
 * the phase before outbound email is configured and for customers whose mailbox is broken. The
 * link is the normal 1-hour single-use reset token; the customer still chooses the password.
 */
export async function adminIssuePasswordResetLink(admin: AdminContext, userId: string): Promise<{ url: string; email: string; expiresAt: Date }> {
  requireAdminRole(admin, ["SUPER_ADMIN"]);
  const db = await getDb();
  const user = await db.query.users.findFirst({ where: and(eq(schema.users.id, userId), isNull(schema.users.deletedAt)), columns: { id: true, email: true, firstName: true } });
  if (!user) throw notFound("User not found");
  const raw = randomToken(32);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.insert(schema.oneTimeTokens).values({ purpose: "PASSWORD_RESET", tokenHash: sha256(raw), userId: user.id, email: user.email, expiresAt });
  // Also clears a lockout so the customer can sign in as soon as they set the new password.
  await db.update(schema.users).set({ lockedUntil: null, failedLoginCount: 0 }).where(eq(schema.users.id, user.id));
  const url = `${env().APP_URL}/reset-password?token=${raw}`;
  sendEmailInBackground(passwordResetEmail(user.email, user.firstName, url));
  await adminAudit(admin, "admin.user_password_reset_issued", { targetType: "user", targetId: user.id });
  return { url, email: user.email, expiresAt };
}

/** Support action for the pre-email phase and for stuck customers: mark a customer's email verified. */
export async function adminVerifyUserEmail(admin: AdminContext, userId: string) {
  requireAdminRole(admin, ["SUPER_ADMIN", "SUPPORT"]);
  const db = await getDb();
  const now = new Date();
  const [row] = await db.update(schema.users).set({ emailVerifiedAt: now, updatedAt: now }).where(and(eq(schema.users.id, userId), isNull(schema.users.emailVerifiedAt))).returning({ id: schema.users.id });
  await adminAudit(admin, "admin.user_email_verified", { targetType: "user", targetId: userId, metadata: { changed: Boolean(row) } });
  return { changed: Boolean(row) };
}

// ---------------------------------------------------------------------------------------------
// Dashboard metrics
// ---------------------------------------------------------------------------------------------

export async function getAdminOverview() {
  const db = await getDb();
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000);

  const [orgs] = await db.select({ total: sql<number>`count(*)::int`, demo: sql<number>`count(*) filter (where ${schema.organizations.isDemo})::int`, newMonth: sql<number>`count(*) filter (where ${schema.organizations.createdAt} >= ${monthAgo})::int` }).from(schema.organizations).where(isNull(schema.organizations.deletedAt));
  const subs = await db.select({ status: schema.subscriptions.status, planCode: schema.subscriptions.planCode, interval: schema.subscriptions.interval, n: sql<number>`count(*)::int` }).from(schema.subscriptions).innerJoin(schema.organizations, eq(schema.subscriptions.organizationId, schema.organizations.id)).where(and(isNull(schema.organizations.deletedAt), eq(schema.organizations.isDemo, false))).groupBy(schema.subscriptions.status, schema.subscriptions.planCode, schema.subscriptions.interval);
  let mrrCents = 0;
  let active = 0;
  let trialing = 0;
  let churned = 0;
  for (const s of subs) {
    if (s.status === "ACTIVE" || s.status === "PAST_DUE") {
      active += s.n;
      const plan = getPlan(s.planCode);
      mrrCents += s.n * (s.interval === "YEAR" ? Math.round(plan.yearlyPriceCents / 12) : plan.monthlyPriceCents);
    } else if (s.status === "TRIALING") trialing += s.n;
    else if (s.status === "CANCELED" || s.status === "UNPAID") churned += s.n;
  }
  const [users] = await db.select({ total: sql<number>`count(*)::int`, activeDay: sql<number>`count(*) filter (where ${schema.users.lastLoginAt} >= ${dayAgo})::int` }).from(schema.users).where(isNull(schema.users.deletedAt));
  const [msgs] = await db.select({ sent: sql<number>`count(*) filter (where ${schema.messages.direction} = 'OUTBOUND')::int`, received: sql<number>`count(*) filter (where ${schema.messages.direction} = 'INBOUND')::int` }).from(schema.messages).where(gte(schema.messages.createdAt, monthAgo));
  const [ai] = await db.select({ runs: sql<number>`count(*)::int`, tokens: sql<number>`coalesce(sum(${schema.aiUsageRecords.inputTokens} + ${schema.aiUsageRecords.outputTokens}),0)::int`, errors: sql<number>`count(*) filter (where ${schema.aiUsageRecords.outcome} like 'error%')::int` }).from(schema.aiUsageRecords).where(gte(schema.aiUsageRecords.createdAt, monthAgo));
  const [webhooks] = await db.select({ failed: sql<number>`count(*) filter (where ${schema.webhookEvents.status} = 'FAILED')::int`, total: sql<number>`count(*)::int` }).from(schema.webhookEvents).where(gte(schema.webhookEvents.receivedAt, dayAgo));
  const [auth] = await db.select({ failed: sql<number>`count(*) filter (where not ${schema.loginAttempts.success})::int`, total: sql<number>`count(*)::int` }).from(schema.loginAttempts).where(gte(schema.loginAttempts.createdAt, dayAgo));
  const [sec] = await db.select({ n: sql<number>`count(*)::int`, critical: sql<number>`count(*) filter (where ${schema.securityEvents.severity} = 'CRITICAL')::int` }).from(schema.securityEvents).where(gte(schema.securityEvents.createdAt, dayAgo));
  const [latency] = await db.select({ p50: sql<number | null>`percentile_cont(0.5) within group (order by ${schema.requestMetrics.durationMs})::int`, p95: sql<number | null>`percentile_cont(0.95) within group (order by ${schema.requestMetrics.durationMs})::int`, errors: sql<number>`count(*) filter (where ${schema.requestMetrics.statusCode} >= 500)::int`, total: sql<number>`count(*)::int` }).from(schema.requestMetrics).where(gte(schema.requestMetrics.createdAt, dayAgo));
  const jobs = await queueStats();
  const [contactMsgs] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.systemSettings).where(ilike(schema.systemSettings.key, "support:%"));

  return {
    businesses: { total: orgs.total - orgs.demo, demo: orgs.demo, newLast30d: orgs.newMonth },
    subscriptions: { active, trialing, churned, mrrCents, arrCents: mrrCents * 12 },
    users: { total: users.total, activeLast24h: users.activeDay },
    messaging: { sentLast30d: msgs.sent, receivedLast30d: msgs.received },
    ai: { runsLast30d: ai.runs, tokensLast30d: ai.tokens, errorsLast30d: ai.errors },
    jobs,
    webhooks: { failedLast24h: webhooks.failed, totalLast24h: webhooks.total },
    auth: { failedLast24h: auth.failed, totalLast24h: auth.total },
    security: { eventsLast24h: sec.n, criticalLast24h: sec.critical },
    api: { p50Ms: latency.p50, p95Ms: latency.p95, errors: latency.errors, sampled: latency.total },
    support: { openIssues: contactMsgs.n },
    system: integrationStatus(),
  };
}

// ---------------------------------------------------------------------------------------------
// Organizations & subscriptions
// ---------------------------------------------------------------------------------------------

export async function adminListOrganizations(q: { search?: string; page?: number; pageSize?: number }) {
  const db = await getDb();
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(100, q.pageSize ?? 25);
  const where = and(isNull(schema.organizations.deletedAt), q.search ? or(ilike(schema.organizations.name, `%${q.search}%`), ilike(schema.organizations.slug, `%${q.search}%`)) : undefined);
  const [items, [{ total }]] = await Promise.all([
    db
      .select({ id: schema.organizations.id, name: schema.organizations.name, slug: schema.organizations.slug, industry: schema.organizations.industry, isDemo: schema.organizations.isDemo, createdAt: schema.organizations.createdAt, onboardingCompletedAt: schema.organizations.onboardingCompletedAt, plan: schema.subscriptions.planCode, status: schema.subscriptions.status, trialEndsAt: schema.subscriptions.trialEndsAt })
      .from(schema.organizations)
      .leftJoin(schema.subscriptions, eq(schema.subscriptions.organizationId, schema.organizations.id))
      .where(where)
      .orderBy(desc(schema.organizations.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.organizations).where(where),
  ]);
  return { items, page, pageSize, total };
}

export async function adminGetOrganization(id: string) {
  const db = await getDb();
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, id) });
  if (!org) throw notFound("Organization not found");
  const [sub, members, numbers, usage, counts] = await Promise.all([
    db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.organizationId, id) }),
    db.select({ userId: schema.users.id, email: schema.users.email, name: sql<string>`${schema.users.firstName} || ' ' || ${schema.users.lastName}`, role: schema.memberships.role, lastLoginAt: schema.users.lastLoginAt }).from(schema.memberships).innerJoin(schema.users, eq(schema.memberships.userId, schema.users.id)).where(eq(schema.memberships.organizationId, id)),
    db.query.phoneNumbers.findMany({ where: eq(schema.phoneNumbers.organizationId, id), columns: { e164: true, status: true, provider: true } }),
    db.query.usageRecords.findMany({ where: eq(schema.usageRecords.organizationId, id), orderBy: [desc(schema.usageRecords.period)], limit: 20 }),
    db.select({ leads: sql<number>`(select count(*) from ${schema.leads} where ${schema.leads.organizationId} = ${id})::int`, conversations: sql<number>`(select count(*) from ${schema.conversations} where ${schema.conversations.organizationId} = ${id})::int`, calls: sql<number>`(select count(*) from ${schema.calls} where ${schema.calls.organizationId} = ${id})::int` }).from(schema.organizations).where(eq(schema.organizations.id, id)),
  ]);
  return { org, subscription: sub ?? null, members, numbers, usage, counts: counts[0] };
}

/** Manual subscription override (support use). Recorded in the admin audit log. */
export async function adminSetSubscription(admin: AdminContext, organizationId: string, input: { planCode?: "STARTER" | "BUSINESS" | "PRO"; status?: (typeof schema.subscriptionStatus.enumValues)[number]; trialEndsAt?: Date | null }) {
  requireAdminRole(admin, ["SUPER_ADMIN", "SUPPORT"]);
  const db = await getDb();
  const [row] = await db.update(schema.subscriptions).set({ ...input, updatedAt: new Date() }).where(eq(schema.subscriptions.organizationId, organizationId)).returning();
  if (!row) throw notFound("Subscription not found");
  await adminAudit(admin, "admin.subscription_override", { targetType: "organization", targetId: organizationId, metadata: input as Record<string, unknown> });
  return row;
}

export async function adminSuspendOrganization(admin: AdminContext, organizationId: string, suspend: boolean) {
  requireAdminRole(admin, ["SUPER_ADMIN"]);
  const db = await getDb();
  await db.update(schema.organizations).set({ deletedAt: suspend ? new Date() : null, updatedAt: new Date() }).where(eq(schema.organizations.id, organizationId));
  if (suspend) await db.update(schema.sessions).set({ activeOrganizationId: null }).where(eq(schema.sessions.activeOrganizationId, organizationId));
  await adminAudit(admin, suspend ? "admin.org_suspended" : "admin.org_restored", { targetType: "organization", targetId: organizationId });
}

export async function adminListUsers(q: { search?: string; page?: number; pageSize?: number }) {
  const db = await getDb();
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(100, q.pageSize ?? 25);
  const where = q.search ? or(ilike(schema.users.email, `%${q.search}%`), ilike(schema.users.lastName, `%${q.search}%`)) : undefined;
  const [items, [{ total }]] = await Promise.all([
    db.query.users.findMany({ where, columns: { id: true, email: true, firstName: true, lastName: true, emailVerifiedAt: true, mfaEnabled: true, lockedUntil: true, lastLoginAt: true, createdAt: true, deletedAt: true }, orderBy: [desc(schema.users.createdAt)], limit: pageSize, offset: (page - 1) * pageSize }),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.users).where(where),
  ]);
  return { items, page, pageSize, total };
}

export async function adminUnlockUser(admin: AdminContext, userId: string) {
  requireAdminRole(admin, ["SUPER_ADMIN", "SUPPORT"]);
  const db = await getDb();
  await db.update(schema.users).set({ lockedUntil: null, failedLoginCount: 0 }).where(eq(schema.users.id, userId));
  await adminAudit(admin, "admin.user_unlocked", { targetType: "user", targetId: userId });
}

export async function adminRevokeUserSessions(admin: AdminContext, userId: string) {
  requireAdminRole(admin, ["SUPER_ADMIN", "SUPPORT"]);
  const db = await getDb();
  const rows = await db.update(schema.sessions).set({ revokedAt: new Date() }).where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt))).returning({ id: schema.sessions.id });
  await adminAudit(admin, "admin.user_sessions_revoked", { targetType: "user", targetId: userId, metadata: { count: rows.length } });
  return rows.length;
}

// ---------------------------------------------------------------------------------------------
// Ops: jobs, webhooks, audit, flags, settings, security
// ---------------------------------------------------------------------------------------------

export async function adminListFailedJobs(limit = 100) {
  const db = await getDb();
  return db.query.jobs.findMany({ where: or(eq(schema.jobs.status, "DEAD"), eq(schema.jobs.status, "FAILED")), orderBy: [desc(schema.jobs.createdAt)], limit });
}

export async function adminRetryJob(admin: AdminContext, jobId: string) {
  requireAdminRole(admin, ["SUPER_ADMIN", "SUPPORT"]);
  await retryDeadJob(jobId);
  await adminAudit(admin, "admin.job_retried", { targetType: "job", targetId: jobId });
}

export async function adminListWebhookEvents(opts: { status?: "FAILED" | "PROCESSED" | "RECEIVED" | "IGNORED"; limit?: number } = {}) {
  const db = await getDb();
  return db.query.webhookEvents.findMany({ where: opts.status ? eq(schema.webhookEvents.status, opts.status) : undefined, orderBy: [desc(schema.webhookEvents.receivedAt)], limit: Math.min(500, opts.limit ?? 100), columns: { id: true, provider: true, externalId: true, eventType: true, organizationId: true, status: true, error: true, attempts: true, receivedAt: true, processedAt: true } });
}

export async function adminListAuditLogs(limit = 200) {
  const db = await getDb();
  return db.query.adminAuditLogs.findMany({ orderBy: [desc(schema.adminAuditLogs.createdAt)], limit });
}

export async function adminListSecurityEvents(limit = 200) {
  const db = await getDb();
  return db.query.securityEvents.findMany({ orderBy: [desc(schema.securityEvents.createdAt)], limit });
}

export async function adminListFeatureFlags() {
  const db = await getDb();
  return db.query.featureFlags.findMany();
}

export async function adminSetFeatureFlag(admin: AdminContext, key: string, input: { enabled?: boolean; description?: string; overrides?: Record<string, boolean> }) {
  requireAdminRole(admin, ["SUPER_ADMIN"]);
  if (!/^[a-z0-9_.-]{2,64}$/.test(key)) throw badRequest("Flag keys are lowercase letters, digits, dots, dashes and underscores");
  const db = await getDb();
  const [row] = await db
    .insert(schema.featureFlags)
    .values({ key, enabled: input.enabled ?? false, description: input.description, overrides: input.overrides ?? {} })
    .onConflictDoUpdate({ target: schema.featureFlags.key, set: { ...input, updatedAt: new Date() } })
    .returning();
  await adminAudit(admin, "admin.feature_flag_set", { targetType: "feature_flag", targetId: key, metadata: input as Record<string, unknown> });
  return row;
}

export async function isFeatureEnabled(key: string, organizationId?: string): Promise<boolean> {
  const db = await getDb();
  const f = await db.query.featureFlags.findFirst({ where: eq(schema.featureFlags.key, key) });
  if (!f) return false;
  if (organizationId && organizationId in f.overrides) return f.overrides[organizationId];
  return f.enabled;
}

const EDITABLE_SETTINGS = new Set(["maintenance_banner", "signup_enabled", "default_trial_days", "support_email"]);

export async function adminListSettings() {
  const db = await getDb();
  const rows = await db.query.systemSettings.findMany();
  return rows.filter((r) => EDITABLE_SETTINGS.has(r.key));
}

export async function adminSetSetting(admin: AdminContext, key: string, value: unknown) {
  requireAdminRole(admin, ["SUPER_ADMIN"]);
  if (!EDITABLE_SETTINGS.has(key)) throw badRequest("Unknown setting");
  const db = await getDb();
  await db.insert(schema.systemSettings).values({ key, value, updatedByAdminId: admin.adminId }).onConflictDoUpdate({ target: schema.systemSettings.key, set: { value, updatedByAdminId: admin.adminId, updatedAt: new Date() } });
  await adminAudit(admin, "admin.setting_changed", { targetType: "setting", targetId: key });
}

export async function getSystemSetting<T>(key: string, fallback: T): Promise<T> {
  const db = await getDb();
  const row = await db.query.systemSettings.findFirst({ where: eq(schema.systemSettings.key, key) });
  return row ? (row.value as T) : fallback;
}

/** Support inquiries from the public contact form live in system_settings under support:* until a ticket system is connected. */
export async function recordSupportInquiry(input: { name: string; email: string; company?: string; message: string; ip: string | null }) {
  const db = await getDb();
  const key = `support:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  await db.insert(schema.systemSettings).values({ key, value: { ...input, receivedAt: new Date().toISOString(), status: "open" } });
  logger.info({ key }, "support inquiry recorded");
  return key;
}

export async function adminListSupportInquiries() {
  const db = await getDb();
  const rows = await db.query.systemSettings.findMany({ where: ilike(schema.systemSettings.key, "support:%"), orderBy: [desc(schema.systemSettings.updatedAt)], limit: 200 });
  return rows.map((r) => ({ key: r.key, ...(r.value as Record<string, unknown>) }));
}

export async function adminResolveSupportInquiry(admin: AdminContext, key: string) {
  const db = await getDb();
  const row = await db.query.systemSettings.findFirst({ where: eq(schema.systemSettings.key, key) });
  if (!row) throw notFound();
  await db.update(schema.systemSettings).set({ value: { ...(row.value as Record<string, unknown>), status: "resolved" }, updatedAt: new Date() }).where(eq(schema.systemSettings.key, key));
  await adminAudit(admin, "admin.support_resolved", { targetType: "support", targetId: key });
}

export async function adminAiUsage(limit = 50) {
  const db = await getDb();
  const monthAgo = new Date(Date.now() - 30 * 86_400_000);
  return db
    .select({ organizationId: schema.aiUsageRecords.organizationId, name: schema.organizations.name, runs: sql<number>`count(*)::int`, tokens: sql<number>`coalesce(sum(${schema.aiUsageRecords.inputTokens} + ${schema.aiUsageRecords.outputTokens}),0)::int`, handoffs: sql<number>`count(*) filter (where ${schema.aiUsageRecords.outcome} like 'handoff%')::int` })
    .from(schema.aiUsageRecords)
    .innerJoin(schema.organizations, eq(schema.aiUsageRecords.organizationId, schema.organizations.id))
    .where(gte(schema.aiUsageRecords.createdAt, monthAgo))
    .groupBy(schema.aiUsageRecords.organizationId, schema.organizations.name)
    .orderBy(desc(sql`sum(${schema.aiUsageRecords.inputTokens} + ${schema.aiUsageRecords.outputTokens})`))
    .limit(limit);
}

export { count };
