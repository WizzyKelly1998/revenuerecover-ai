# RevenueRecover AI — Security Architecture

This is the internal security design. The public-facing summary lives at `/security` on the
marketing site and must never claim more than what is implemented here.

## 1. Threat model

Assets: customer PII (names, phones, addresses, conversation text), business configuration,
provider credentials (Twilio/Stripe/AI keys — platform-level, not per tenant), billing state,
admin access.

Adversaries: anonymous internet (credential stuffing, webhook forgery, API abuse), a malicious
or compromised customer account (cross-tenant access, privilege escalation), a malicious SMS
sender (prompt injection, loop induction, cost inflation), a compromised employee account.

## 2. Controls by layer

### 2.1 Transport & headers
- HTTPS only in production (`Strict-Transport-Security` 1 year, preload-ready).
- Security headers set in `src/proxy.ts` for every response:
  `Content-Security-Policy` (nonce-based scripts, `frame-ancestors 'none'`, no inline event
  handlers), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy` (camera/mic/geolocation off), `X-Frame-Options: DENY`.
- Request body size limits on all route handlers (default 256 KB, file uploads 5 MB).

### 2.2 Authentication
- Passwords hashed with **argon2id** (`@node-rs/argon2`, memory 64 MiB, iterations 3,
  parallelism 1). Hashes never leave the auth module; `users` selects exclude `password_hash`
  by default.
- Password policy: ≥ 10 chars, checked against a small common-password list, no max other than 256.
- Sessions: 32-byte random token; DB stores `sha256(token)` only. Cookie `rr_session` is
  `HttpOnly; Secure; SameSite=Lax; Path=/`. Idle timeout 14 days, absolute 30 days, sliding
  refresh. Session row records IP + user-agent hash for suspicious-login detection.
- Login regenerates the session (no fixation). Logout deletes the row. "Sign out everywhere"
  deletes all rows for the user. Password change/reset revokes all sessions.
- Email verification offers a one-click link (1 hour) and a 6-digit code (15 minutes) in the same
  email; both single-use, stored hashed (the code hash is bound to the user id), 5 code guesses per
  15 minutes per user, and a resend invalidates earlier codes. Password reset uses a 1-hour link.
- Lockout: after 5 failed attempts per account or per IP in 15 minutes → 15-minute lock, with
  exponential growth. Attempts logged to `login_attempts`.
- MFA: TOTP (RFC 6238) via `otpauth`; secrets encrypted at rest with `APP_ENCRYPTION_KEY`
  (AES-256-GCM); 10 single-use recovery codes stored hashed. Optional for customers,
  **mandatory for platform admins**.
- New-device / new-country login sends an email alert (suspicious-login detection).
- Google sign-in (`src/lib/auth/google.ts`): OIDC authorization-code flow with PKCE (S256);
  `state` and the code verifier live in a signed (HMAC-SHA256), HttpOnly, 10-minute cookie scoped
  to `/api/auth/google`; the profile is fetched from Google's userinfo endpoint over TLS rather
  than parsed from an unverified id_token. Identity is the Google `sub`, never the email. Linking
  to an existing password account requires Google's `email_verified=true`. Post-login `next`
  is restricted to same-origin paths. Pending-MFA tokens ride in the URL fragment (never sent to
  the server or leaked through Referer). Google-only accounts have `password_hash = NULL`;
  password login for them fails with the generic error, and disabling MFA requires setting a
  password first.

### 2.3 CSRF
- All state-changing API routes require `Origin`/`Referer` to match `APP_URL` **and** a
  double-submit token: cookie `rr_csrf` (not HttpOnly) mirrored in header `x-csrf-token`.
- Webhooks are exempt (they authenticate by signature) and API-key requests are exempt
  (no cookies involved).

### 2.4 Authorization & tenancy
- See ARCHITECTURE §6–7. Tenant ID from session only. Every query filtered by
  `organization_id`. Permissions checked server-side in `withApi`.
- Object references across tenants → 404. Enumeration protected by UUIDv7 IDs and pagination
  cursors that are HMAC-signed.
- Role changes: only OWNER can promote to ADMIN/OWNER; last OWNER cannot be demoted/removed.

### 2.5 Input validation & injection
- zod schemas for every body/query/param. Unknown keys stripped.
- Drizzle parameterises all SQL. Raw SQL fragments only via `sql` template with bound values.
- Output encoding: React escapes by default; we never use `dangerouslySetInnerHTML` with user
  content. Email templates escape interpolations.
- File uploads (knowledge documents): allow-list `text/plain`, `text/markdown`, `application/pdf`,
  max 5 MB, magic-byte sniff, filename normalised, stored under an opaque key, never executed.
- SSRF: the only outbound HTTP the app makes on user input is none — integration webhooks
  (user-provided URLs) are validated to be `https`, resolved and rejected if they hit private
  ranges (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, ::1, fc00::/7), and sent from the
  worker with a 10 s timeout and no redirects.
- Path traversal: no filesystem access from request parameters.

### 2.6 Rate limiting
Sliding window in Redis when `REDIS_URL` is set, otherwise per-process memory (documented
limitation for multi-instance deployments without Redis).

| Scope | Limit |
|---|---|
| login | 10 / 15 min per IP, 5 / 15 min per account |
| signup | 5 / hour per IP |
| password reset | 3 / hour per email, 10 / hour per IP |
| API (session) | 600 / min per user |
| API (key) | 300 / min per key |
| SMS send | plan-based per org per day + 10 / min per conversation |
| AI generate | 30 / min per org |
| webhooks | 600 / min per provider (signature still verified first) |
| admin endpoints | 120 / min per admin |
| exports | 5 / hour per org |

### 2.7 Webhooks
- Twilio: `X-Twilio-Signature` HMAC-SHA1 over full URL + sorted params, using
  `TWILIO_AUTH_TOKEN`; timing-safe compare. Rejected → 403, logged.
- Stripe: `stripe.webhooks.constructEvent` with raw body and `STRIPE_WEBHOOK_SECRET`; 5-minute
  tolerance (replay protection).
- Idempotency: `webhook_events(provider, external_id)` unique; duplicates return 200 without
  side effects. Event processing state machine: RECEIVED → PROCESSED | FAILED (retryable by
  admin).

### 2.8 AI safety
- Instruction hierarchy and untrusted-content wrapping (ARCHITECTURE §10).
- Tool allow-list with zod-validated inputs; tools receive `TenantContext`; no raw DB tool.
- Output filters: banned-claim patterns (guarantee, licensed, certified, discount, "we'll be there
  at", price figures not in configured ranges), max 480 chars per SMS reply, no URLs unless in
  the org allow-list.
- Cost guards: plan token budget/month, 25 AI turns per conversation, 30 req/min per org,
  automatic pause + owner notification when budget hits 90 %.
- Loop guard: never respond to messages from known business/system numbers; per-conversation
  cool-down if the customer sends >6 messages / minute.
- Prompt-injection heuristics log `security_events` and do not alter the agent's authority.

### 2.9 Secrets
- All secrets come from environment variables validated in `src/lib/env.ts` (server-only
  module; importing it in a client component fails the build).
- `.env*` in `.gitignore`; `env.example` has placeholders only.
- `npm run secrets:scan` greps the tree for key-shaped strings (AKIA…, sk_live_…, SK…, etc.).
- Per-tenant secrets (integration API keys) encrypted with AES-256-GCM using `APP_ENCRYPTION_KEY`;
  only the last 4 characters are ever returned to the UI.
- Logs redact `authorization`, `cookie`, `password`, `token`, `secret`, `apiKey`, message bodies.

### 2.10 Audit logging
`audit_logs` (tenant-scoped) and `admin_audit_logs` (platform, append-only — no UPDATE/DELETE
grants in production role). Events: login/logout, password/MFA changes, role changes, billing
changes, integration changes, API-key changes, exports, admin actions, suspicious activity.
Fields: timestamp, actor, tenant, action, resource type/id, IP, user agent hash, result,
metadata (never secrets or message bodies).

### 2.11 Admin realm
- `/ops/*` UI and `/api/admin/*` routes use `admin_sessions` + `rr_admin_session` cookie,
  separate from customer auth. Customer cookies are ignored there and vice versa.
- MFA mandatory (enforced at login; no MFA → cannot complete login).
- Roles: SUPER_ADMIN (owner), SUPPORT, READ_ONLY. Owners invite staff from `/ops/team`: the invitee
  gets a 72-hour single-use link (token stored hashed) to choose a password, then enrols MFA on first
  sign-in. Owners can change roles, deactivate (sessions revoked immediately) and reset a lost
  authenticator. An owner cannot demote/deactivate themselves, and the last active owner cannot be
  removed. Every one of these actions is in the append-only admin audit log.
- `ADMIN_IP_ALLOWLIST` optional CIDR list.
- Every mutation writes `admin_audit_logs`.
- Admin UI never shows raw secrets; provider keys show "configured / not configured".

### 2.12 Privacy
- Data retention setting per org (conversation/message purge after N days, default 365).
- Account deletion: soft-delete immediately, hard purge job after 30 days.
- Data export: JSON archive generated by a worker job, downloadable via signed URL for 24 h.
- Opt-out: STOP/UNSUBSCRIBE/CANCEL/END/QUIT set `contacts.sms_opt_out_at`; the messaging
  layer refuses sends to opted-out contacts; START/UNSTOP re-opts in. Consent source stored on
  the contact.
- Legal review required (documented, not claimed): TCPA consent language, A2P 10DLC brand and
  campaign registration, state privacy laws (CCPA/CPRA and others), call-recording notice if
  recording is enabled.

## 3. Security testing (automated)
- `tests/security/tenant-isolation.test.ts` — every tenant endpoint × cross-tenant session.
- `tests/security/authz.test.ts` — role matrix, last-owner rule, privilege escalation.
- `tests/security/auth.test.ts` — lockout, session revocation, expired sessions, fixation.
- `tests/security/webhooks.test.ts` — bad signature, replayed event, duplicate event.
- `tests/security/csrf.test.ts` — missing/invalid origin and token.
- `tests/security/ai-guardrails.test.ts` — injection strings, banned claims, loop/turn caps.
- `npm run secrets:scan` in CI.

## 4. Known limitations (be honest with customers)
- In-memory rate limiting is per process; run Redis for multi-instance deployments.
- SMS content is stored in plaintext in Postgres (needed for the product); rely on disk
  encryption at the DB provider and restrict DB access.
- No formal penetration test has been performed on this codebase. The security page says so.
