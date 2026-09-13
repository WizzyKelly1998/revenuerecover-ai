import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { audit } from "@/lib/audit";
import { consumeRecoveryCode, generateRecoveryCodes, generateTotpSecret, otpauthUri, verifyTotp } from "@/lib/auth/mfa";
import { hashPassword, validatePasswordStrength, verifyPassword } from "@/lib/auth/password";
import { createSession, revokeAllSessions } from "@/lib/auth/session";
import { randomInt } from "node:crypto";
import { fingerprint, randomToken, sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";
import type { GoogleProfile } from "@/lib/auth/google";
import { AppError, badRequest, conflict, notFound, unauthorized, validationError } from "@/lib/errors";
import { logger } from "@/lib/observability/logger";
import { newDeviceLoginEmail, passwordResetEmail, verificationEmail } from "@/lib/providers/email/templates";
import { sendEmailInBackground } from "@/lib/providers/email";
import { rateLimit, RULES } from "@/lib/rate-limit";

const LOCK_BASE_MINUTES = 15;
const MAX_FAILED = 5;
const TOKEN_TTL_MS = 60 * 60 * 1000;
const MFA_LOGIN_TTL_MS = 10 * 60 * 1000;

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function actor(userId: string, meta: RequestMeta, label: string) {
  return { organizationId: null as unknown as string, userId, ipAddress: meta.ip, userAgentHash: fingerprint(meta.userAgent), actorLabel: label };
}

// ---------------------------------------------------------------------------------------------
// Signup & verification
// ---------------------------------------------------------------------------------------------

export async function signup(
  input: { email: string; password: string; firstName: string; lastName: string },
  meta: RequestMeta,
): Promise<{ userId: string; sessionToken: string }> {
  const email = normalizeEmail(input.email);
  const weak = validatePasswordStrength(input.password);
  if (weak) throw validationError(weak, { password: [weak] });

  const db = await getDb();
  const existing = await db.query.users.findFirst({ where: eq(schema.users.email, email), columns: { id: true } });
  if (existing) {
    // Do not reveal existence to the caller beyond a generic conflict; UI suggests login/reset.
    throw conflict("An account with that email already exists. Try signing in or resetting your password.");
  }

  const passwordHash = await hashPassword(input.password);
  const [user] = await db
    .insert(schema.users)
    .values({ email, passwordHash, firstName: input.firstName.trim(), lastName: input.lastName.trim() })
    .returning({ id: schema.users.id });

  await issueVerificationEmail(user.id, email, input.firstName);
  const { token } = await createSession({ userId: user.id, activeOrganizationId: null, ipAddress: meta.ip, userAgent: meta.userAgent, mfaVerified: false });
  await audit(actor(user.id, meta, email), "auth.signup", { resourceType: "user", resourceId: user.id });
  return { userId: user.id, sessionToken: token };
}

const CODE_TTL_MS = 15 * 60 * 1000;

/** 6-digit code hashed together with the user id, so a guess for one account is useless for another. */
function codeHash(userId: string, code: string): string {
  return sha256(`code:${userId}:${code}`);
}

async function issueVerificationEmail(userId: string, email: string, firstName: string) {
  const db = await getDb();
  const raw = randomToken(32);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // Invalidate earlier codes so only the latest email is valid (a resend must not leave two live codes).
  await db.update(schema.oneTimeTokens).set({ consumedAt: new Date() }).where(and(eq(schema.oneTimeTokens.userId, userId), eq(schema.oneTimeTokens.purpose, "EMAIL_VERIFY"), isNull(schema.oneTimeTokens.consumedAt)));
  await db.insert(schema.oneTimeTokens).values([
    { purpose: "EMAIL_VERIFY", tokenHash: sha256(raw), userId, email, expiresAt: new Date(Date.now() + TOKEN_TTL_MS) },
    { purpose: "EMAIL_VERIFY", tokenHash: codeHash(userId, code), userId, email, payload: { kind: "code" }, expiresAt: new Date(Date.now() + CODE_TTL_MS) },
  ]);
  const url = `${env().APP_URL}/verify-email?token=${raw}`;
  sendEmailInBackground(verificationEmail(email, firstName, url, code));
}

/** Verify with the 6-digit code from the email. Requires the signed-in (unverified) user. */
export async function verifyEmailCode(userId: string, code: string, meta: RequestMeta): Promise<{ userId: string }> {
  const rl = await rateLimit(`verify-code:${userId}`, RULES.verifyCode);
  if (!rl.allowed) throw new AppError("RATE_LIMITED", "Too many attempts. Request a new code and try again in 15 minutes.");
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 6) throw badRequest("Enter the 6-digit code from the email.");
  const db = await getDb();
  const now = new Date();
  const row = await db.query.oneTimeTokens.findFirst({
    where: and(eq(schema.oneTimeTokens.tokenHash, codeHash(userId, digits)), eq(schema.oneTimeTokens.userId, userId), eq(schema.oneTimeTokens.purpose, "EMAIL_VERIFY"), isNull(schema.oneTimeTokens.consumedAt), gt(schema.oneTimeTokens.expiresAt, now)),
  });
  if (!row) throw badRequest("That code is incorrect or has expired.");
  await db.transaction(async (tx) => {
    // Consume every outstanding verification token for this user (the link included).
    await tx.update(schema.oneTimeTokens).set({ consumedAt: now }).where(and(eq(schema.oneTimeTokens.userId, userId), eq(schema.oneTimeTokens.purpose, "EMAIL_VERIFY"), isNull(schema.oneTimeTokens.consumedAt)));
    await tx.update(schema.users).set({ emailVerifiedAt: now, updatedAt: now }).where(and(eq(schema.users.id, userId), isNull(schema.users.emailVerifiedAt)));
  });
  await audit(actor(userId, meta, row.email ?? ""), "auth.email_verified", { resourceType: "user", resourceId: userId, metadata: { method: "code" } });
  return { userId };
}

export async function resendVerification(userId: string, meta: RequestMeta): Promise<void> {
  const rl = await rateLimit(`verify-resend:${userId}`, RULES.verifyResend);
  if (!rl.allowed) throw new AppError("RATE_LIMITED", "Please wait before requesting another email.");
  const db = await getDb();
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { id: true, email: true, firstName: true, emailVerifiedAt: true } });
  if (!user) throw notFound();
  if (user.emailVerifiedAt) return;
  await issueVerificationEmail(user.id, user.email, user.firstName);
  logger.debug({ userId, requestId: meta.requestId }, "verification resent");
}

export async function verifyEmail(rawToken: string, meta: RequestMeta): Promise<{ userId: string }> {
  const db = await getDb();
  const now = new Date();
  const row = await db.query.oneTimeTokens.findFirst({
    where: and(eq(schema.oneTimeTokens.tokenHash, sha256(rawToken)), eq(schema.oneTimeTokens.purpose, "EMAIL_VERIFY"), isNull(schema.oneTimeTokens.consumedAt), gt(schema.oneTimeTokens.expiresAt, now)),
  });
  if (!row || !row.userId) throw badRequest("This verification link is invalid or has expired.");
  await db.transaction(async (tx) => {
    await tx.update(schema.oneTimeTokens).set({ consumedAt: now }).where(eq(schema.oneTimeTokens.id, row.id));
    await tx.update(schema.users).set({ emailVerifiedAt: now, updatedAt: now }).where(and(eq(schema.users.id, row.userId!), isNull(schema.users.emailVerifiedAt)));
  });
  await audit(actor(row.userId, meta, row.email ?? ""), "auth.email_verified", { resourceType: "user", resourceId: row.userId });
  return { userId: row.userId };
}

// ---------------------------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------------------------

export type LoginResult =
  | { kind: "session"; sessionToken: string; userId: string; organizationId: string | null }
  | { kind: "mfa_required"; mfaToken: string };

async function recordAttempt(email: string, ip: string | null, success: boolean, reason?: string) {
  const db = await getDb();
  await db.insert(schema.loginAttempts).values({ email, ipAddress: ip, success, reason });
}

export async function login(input: { email: string; password: string }, meta: RequestMeta): Promise<LoginResult> {
  const email = normalizeEmail(input.email);
  const db = await getDb();

  const [ipRl, acctRl] = await Promise.all([
    rateLimit(`login:ip:${meta.ip ?? "unknown"}`, RULES.loginIp),
    rateLimit(`login:acct:${email}`, RULES.loginAccount),
  ]);
  if (!ipRl.allowed || !acctRl.allowed) {
    await recordAttempt(email, meta.ip, false, "rate_limited");
    throw new AppError("RATE_LIMITED", "Too many sign-in attempts. Please wait 15 minutes and try again.");
  }

  const user = await db.query.users.findFirst({ where: and(eq(schema.users.email, email), isNull(schema.users.deletedAt)) });
  const generic = unauthorized("Incorrect email or password.");

  if (!user) {
    // Burn comparable time so account enumeration by timing is harder.
    await verifyPassword("$argon2id$v=19$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", input.password);
    await recordAttempt(email, meta.ip, false, "no_user");
    throw generic;
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    await recordAttempt(email, meta.ip, false, "locked");
    const mins = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000);
    throw new AppError("RATE_LIMITED", `This account is temporarily locked. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
  }

  // Accounts created through Google sign-in have no password until they set one via reset.
  // Treat that as a failed password (generic error) so the response cannot be used to probe
  // which sign-in method an address uses.
  const ok = user.passwordHash ? await verifyPassword(user.passwordHash, input.password) : false;
  if (!ok) {
    const failed = user.failedLoginCount + 1;
    const lock = failed >= MAX_FAILED;
    // Exponential lock: 15, 30, 60 min... capped at 24h.
    const lockMinutes = lock ? Math.min(LOCK_BASE_MINUTES * 2 ** Math.max(0, failed - MAX_FAILED), 24 * 60) : 0;
    await db
      .update(schema.users)
      .set({ failedLoginCount: failed, lockedUntil: lock ? new Date(now.getTime() + lockMinutes * 60000) : null })
      .where(eq(schema.users.id, user.id));
    await recordAttempt(email, meta.ip, false, "bad_password");
    await audit(actor(user.id, meta, email), "auth.login_failed", { result: "failure", metadata: { locked: lock } });
    if (lock) {
      await db.insert(schema.securityEvents).values({ severity: "WARN", type: "account_locked", userId: user.id, ipAddress: meta.ip, details: { failed } });
    }
    throw generic;
  }

  // Password OK. Determine the org to activate and whether MFA is needed.
  const membership = await pickDefaultMembership(user.id, user.defaultOrganizationId);

  if (user.mfaEnabled) {
    const raw = randomToken(32);
    await db.insert(schema.oneTimeTokens).values({
      purpose: "MFA_LOGIN",
      tokenHash: sha256(raw),
      userId: user.id,
      email,
      payload: { organizationId: membership?.organizationId ?? null, ip: meta.ip, ua: meta.userAgent },
      expiresAt: new Date(Date.now() + MFA_LOGIN_TTL_MS),
    });
    await recordAttempt(email, meta.ip, true, "mfa_pending");
    return { kind: "mfa_required", mfaToken: raw };
  }

  return finalizeLogin(user, membership?.organizationId ?? null, meta, false);
}

async function pickDefaultMembership(userId: string, preferred: string | null) {
  const db = await getDb();
  if (preferred) {
    const m = await db.query.memberships.findFirst({ where: and(eq(schema.memberships.userId, userId), eq(schema.memberships.organizationId, preferred)) });
    if (m) return m;
  }
  return db.query.memberships.findFirst({ where: eq(schema.memberships.userId, userId), orderBy: [desc(schema.memberships.createdAt)] });
}

async function finalizeLogin(
  user: typeof schema.users.$inferSelect,
  organizationId: string | null,
  meta: RequestMeta,
  mfaVerified: boolean,
): Promise<LoginResult> {
  const db = await getDb();
  const now = new Date();

  // Suspicious-login heuristic: a device/IP fingerprint we have not seen for this user before.
  const uaHash = fingerprint(meta.userAgent);
  const seen = await db.query.sessions.findFirst({
    where: and(eq(schema.sessions.userId, user.id), uaHash ? eq(schema.sessions.userAgentHash, uaHash) : sql`false`),
    columns: { id: true },
  });
  const knownIp = meta.ip
    ? await db.query.sessions.findFirst({ where: and(eq(schema.sessions.userId, user.id), eq(schema.sessions.ipAddress, meta.ip)), columns: { id: true } })
    : null;
  const isNewDevice = Boolean(user.lastLoginAt) && !seen && !knownIp;

  const { token } = await createSession({ userId: user.id, activeOrganizationId: organizationId, ipAddress: meta.ip, userAgent: meta.userAgent, mfaVerified });
  await db.update(schema.users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: now }).where(eq(schema.users.id, user.id));
  await recordAttempt(user.email, meta.ip, true);
  await audit({ ...actor(user.id, meta, user.email), organizationId: organizationId as string }, "auth.login", { resourceType: "user", resourceId: user.id, metadata: { mfa: mfaVerified, newDevice: isNewDevice } });

  if (isNewDevice) {
    await db.insert(schema.securityEvents).values({ severity: "INFO", type: "new_device_login", userId: user.id, ipAddress: meta.ip, details: { uaHash } });
    await audit(actor(user.id, meta, user.email), "auth.suspicious_login", { metadata: { reason: "new_device" } });
    if (user.notificationPreferences.email) sendEmailInBackground(newDeviceLoginEmail(user.email, user.firstName, { ip: meta.ip, when: now }));
  }

  return { kind: "session", sessionToken: token, userId: user.id, organizationId };
}

// ---------------------------------------------------------------------------------------------
// Google sign-in
// ---------------------------------------------------------------------------------------------

/**
 * Sign in (or sign up) with a verified Google profile. Returns the same LoginResult as password
 * login so MFA still applies to Google users.
 *
 * Linking policy: a Google account is matched to an existing user only when Google reports the
 * email as verified and it equals the user's email. Unverified Google emails are refused outright
 * rather than creating a second account with a colliding address.
 */
export async function loginWithGoogle(profile: GoogleProfile, meta: RequestMeta): Promise<LoginResult> {
  if (!profile.emailVerified) throw unauthorized("Your Google account's email address is not verified. Verify it with Google, or sign up with a password instead.");
  const email = normalizeEmail(profile.email);
  const db = await getDb();
  const now = new Date();

  const rl = await rateLimit(`login:ip:${meta.ip ?? "unknown"}`, RULES.loginIp);
  if (!rl.allowed) throw new AppError("RATE_LIMITED", "Too many sign-in attempts. Please wait 15 minutes and try again.");

  const linked = await db.query.oauthAccounts.findFirst({ where: and(eq(schema.oauthAccounts.provider, "google"), eq(schema.oauthAccounts.providerAccountId, profile.sub)) });
  let user = linked ? await db.query.users.findFirst({ where: and(eq(schema.users.id, linked.userId), isNull(schema.users.deletedAt)) }) : undefined;
  let created = false;

  if (!user) {
    // Link to an existing password account with the same (Google-verified) email, else create.
    user = await db.query.users.findFirst({ where: and(eq(schema.users.email, email), isNull(schema.users.deletedAt)) });
    if (!user) {
      const [row] = await db
        .insert(schema.users)
        .values({ email, passwordHash: null, firstName: profile.givenName.trim().slice(0, 60), lastName: profile.familyName.trim().slice(0, 60), emailVerifiedAt: now })
        .returning();
      user = row;
      created = true;
    }
    await db
      .insert(schema.oauthAccounts)
      .values({ userId: user.id, provider: "google", providerAccountId: profile.sub, email })
      .onConflictDoNothing();
  }

  if (user.lockedUntil && user.lockedUntil > now) {
    await recordAttempt(email, meta.ip, false, "locked");
    throw new AppError("RATE_LIMITED", "This account is temporarily locked. Try again later.");
  }
  // Google confirmed the address; a pending verification email is now moot.
  if (!user.emailVerifiedAt) await db.update(schema.users).set({ emailVerifiedAt: now, updatedAt: now }).where(eq(schema.users.id, user.id));

  if (created) await audit(actor(user.id, meta, email), "auth.signup", { resourceType: "user", resourceId: user.id, metadata: { method: "google" } });
  if (!linked) await audit(actor(user.id, meta, email), "auth.oauth_linked", { resourceType: "user", resourceId: user.id, metadata: { provider: "google" } });

  const membership = await pickDefaultMembership(user.id, user.defaultOrganizationId);
  if (user.mfaEnabled) {
    const raw = randomToken(32);
    await db.insert(schema.oneTimeTokens).values({
      purpose: "MFA_LOGIN",
      tokenHash: sha256(raw),
      userId: user.id,
      email,
      payload: { organizationId: membership?.organizationId ?? null, ip: meta.ip, ua: meta.userAgent },
      expiresAt: new Date(Date.now() + MFA_LOGIN_TTL_MS),
    });
    await recordAttempt(email, meta.ip, true, "mfa_pending");
    return { kind: "mfa_required", mfaToken: raw };
  }
  return finalizeLogin(user, membership?.organizationId ?? null, meta, false);
}

export async function completeMfaLogin(input: { mfaToken: string; code: string }, meta: RequestMeta): Promise<LoginResult> {
  const db = await getDb();
  const now = new Date();
  const row = await db.query.oneTimeTokens.findFirst({
    where: and(eq(schema.oneTimeTokens.tokenHash, sha256(input.mfaToken)), eq(schema.oneTimeTokens.purpose, "MFA_LOGIN"), isNull(schema.oneTimeTokens.consumedAt), gt(schema.oneTimeTokens.expiresAt, now)),
  });
  if (!row?.userId) throw unauthorized("Your sign-in session expired. Please sign in again.");

  const rl = await rateLimit(`mfa:${row.userId}`, RULES.mfaVerify);
  if (!rl.allowed) throw new AppError("RATE_LIMITED", "Too many code attempts. Sign in again in 15 minutes.");

  const secret = await db.query.mfaSecrets.findFirst({ where: eq(schema.mfaSecrets.userId, row.userId) });
  if (!secret?.confirmedAt) throw unauthorized("MFA is not set up for this account.");

  let valid = verifyTotp(secret.encryptedSecret, input.code);
  if (!valid) {
    const remaining = consumeRecoveryCode(secret.recoveryCodeHashes, input.code);
    if (remaining) {
      valid = true;
      await db.update(schema.mfaSecrets).set({ recoveryCodeHashes: remaining }).where(eq(schema.mfaSecrets.id, secret.id));
    }
  }
  if (!valid) {
    await recordAttempt(row.email ?? "", meta.ip, false, "bad_mfa");
    throw unauthorized("That code is not valid.");
  }

  await db.update(schema.oneTimeTokens).set({ consumedAt: now }).where(eq(schema.oneTimeTokens.id, row.id));
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, row.userId) });
  if (!user) throw unauthorized();
  const orgId = (row.payload?.organizationId as string | null) ?? null;
  return finalizeLogin(user, orgId, meta, true);
}

// ---------------------------------------------------------------------------------------------
// Password reset / change
// ---------------------------------------------------------------------------------------------

export async function requestPasswordReset(emailInput: string, meta: RequestMeta): Promise<void> {
  const email = normalizeEmail(emailInput);
  const [a, b] = await Promise.all([
    rateLimit(`pwreset:email:${email}`, RULES.passwordResetEmail),
    rateLimit(`pwreset:ip:${meta.ip ?? "unknown"}`, RULES.passwordResetIp),
  ]);
  // Always respond identically to the caller. Silently skip when rate limited.
  if (!a.allowed || !b.allowed) return;
  const db = await getDb();
  const user = await db.query.users.findFirst({ where: and(eq(schema.users.email, email), isNull(schema.users.deletedAt)), columns: { id: true, firstName: true } });
  if (!user) return;
  const raw = randomToken(32);
  await db.insert(schema.oneTimeTokens).values({ purpose: "PASSWORD_RESET", tokenHash: sha256(raw), userId: user.id, email, expiresAt: new Date(Date.now() + TOKEN_TTL_MS) });
  sendEmailInBackground(passwordResetEmail(email, user.firstName, `${env().APP_URL}/reset-password?token=${raw}`));
  await audit(actor(user.id, meta, email), "auth.password_reset_requested");
}

export async function resetPassword(input: { token: string; password: string }, meta: RequestMeta): Promise<void> {
  const weak = validatePasswordStrength(input.password);
  if (weak) throw validationError(weak, { password: [weak] });
  const db = await getDb();
  const now = new Date();
  const row = await db.query.oneTimeTokens.findFirst({
    where: and(eq(schema.oneTimeTokens.tokenHash, sha256(input.token)), eq(schema.oneTimeTokens.purpose, "PASSWORD_RESET"), isNull(schema.oneTimeTokens.consumedAt), gt(schema.oneTimeTokens.expiresAt, now)),
  });
  if (!row?.userId) throw badRequest("This reset link is invalid or has expired.");
  const passwordHash = await hashPassword(input.password);
  await db.transaction(async (tx) => {
    await tx.update(schema.oneTimeTokens).set({ consumedAt: now }).where(eq(schema.oneTimeTokens.id, row.id));
    await tx
      .update(schema.users)
      .set({ passwordHash, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null, emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, ${now})`, updatedAt: now })
      .where(eq(schema.users.id, row.userId!));
  });
  await revokeAllSessions(row.userId);
  await audit(actor(row.userId, meta, row.email ?? ""), "auth.password_reset", { resourceType: "user", resourceId: row.userId });
}

export async function changePassword(userId: string, input: { currentPassword: string; newPassword: string }, meta: RequestMeta, keepSessionId?: string): Promise<void> {
  const weak = validatePasswordStrength(input.newPassword);
  if (weak) throw validationError(weak, { newPassword: [weak] });
  const db = await getDb();
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!user) throw notFound();
  if (user.passwordHash && !(await verifyPassword(user.passwordHash, input.currentPassword))) throw unauthorized("Current password is incorrect.");
  const now = new Date();
  await db.update(schema.users).set({ passwordHash: await hashPassword(input.newPassword), passwordChangedAt: now, updatedAt: now }).where(eq(schema.users.id, userId));
  await revokeAllSessions(userId, keepSessionId);
  // The kept session was created before passwordChangedAt; refresh its createdAt so it survives resolveSession().
  if (keepSessionId) await db.update(schema.sessions).set({ createdAt: new Date(now.getTime() + 1000) }).where(eq(schema.sessions.id, keepSessionId));
  await audit(actor(userId, meta, user.email), "auth.password_changed", { resourceType: "user", resourceId: userId });
}

// ---------------------------------------------------------------------------------------------
// MFA enrollment
// ---------------------------------------------------------------------------------------------

export async function beginMfaEnrollment(userId: string): Promise<{ otpauthUrl: string; secret: string }> {
  const db = await getDb();
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { email: true, mfaEnabled: true } });
  if (!user) throw notFound();
  if (user.mfaEnabled) throw conflict("Two-factor authentication is already enabled.");
  const { encrypted, base32 } = generateTotpSecret();
  await db
    .insert(schema.mfaSecrets)
    .values({ userId, encryptedSecret: encrypted, recoveryCodeHashes: [] })
    .onConflictDoUpdate({ target: schema.mfaSecrets.userId, set: { encryptedSecret: encrypted, confirmedAt: null, recoveryCodeHashes: [] } });
  return { otpauthUrl: otpauthUri(base32, user.email), secret: base32 };
}

export async function confirmMfaEnrollment(userId: string, code: string, meta: RequestMeta): Promise<{ recoveryCodes: string[] }> {
  const db = await getDb();
  const secret = await db.query.mfaSecrets.findFirst({ where: eq(schema.mfaSecrets.userId, userId) });
  if (!secret) throw badRequest("Start MFA setup first.");
  if (!verifyTotp(secret.encryptedSecret, code)) throw badRequest("That code is not valid. Check your authenticator app and try again.");
  const { plain, hashes } = generateRecoveryCodes();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(schema.mfaSecrets).set({ confirmedAt: now, recoveryCodeHashes: hashes }).where(eq(schema.mfaSecrets.id, secret.id));
    await tx.update(schema.users).set({ mfaEnabled: true, updatedAt: now }).where(eq(schema.users.id, userId));
  });
  await audit(actor(userId, meta, ""), "auth.mfa_enabled", { resourceType: "user", resourceId: userId });
  return { recoveryCodes: plain };
}

export async function disableMfa(userId: string, password: string, meta: RequestMeta): Promise<void> {
  const db = await getDb();
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!user) throw notFound();
  if (!user.passwordHash) throw badRequest("Set a password first (Settings → Security) before turning off two-factor authentication.");
  if (!(await verifyPassword(user.passwordHash, password))) throw unauthorized("Password is incorrect.");
  await db.transaction(async (tx) => {
    await tx.delete(schema.mfaSecrets).where(eq(schema.mfaSecrets.userId, userId));
    await tx.update(schema.users).set({ mfaEnabled: false, updatedAt: new Date() }).where(eq(schema.users.id, userId));
  });
  await audit(actor(userId, meta, user.email), "auth.mfa_disabled", { resourceType: "user", resourceId: userId });
}
