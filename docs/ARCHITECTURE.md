# RevenueRecover AI — Architecture

> "Turn missed calls into booked customers."

This document is the source of truth for how the system is put together. Read it before
touching anything under `src/`.

---

## 1. What the product does (and the market it serves)

Home-service companies in the U.S. (HVAC, plumbing, roofing, electrical, landscaping,
remodeling) lose customers in four predictable ways:

1. The phone rings while the tech is on a roof — the call is missed and the caller
   moves to the next Google result.
2. A web/phone lead arrives and nobody follows up for hours.
3. An estimate goes out and is never chased.
4. A prospect goes quiet after one exchange.

Market research (September 2026) against Podium, Hatch, Avoca, Numa, CallRail, OpenPhone,
GoHighLevel and a dozen smaller "missed-call text-back" tools surfaced the things owners
actually ask for, which drive the design decisions below:

| What owners want | How it shapes the architecture |
|---|---|
| **The phone must ring first.** Owners hate tools that intercept calls. | We never answer calls. We attach to the *no-answer / busy / failed* outcome of the owner's real number via provider status callbacks. Text-back fires only after the human had the chance. |
| **Text-back within seconds.** | Missed-call webhook → job enqueued in the same DB transaction → worker sends within ~1–3 s. No polling. |
| **Two-way conversation, not one auto-reply.** | Full conversational AI agent with a tool-belt (qualify, collect info, propose appointment, escalate). |
| **Multi-touch sequences beat single texts.** (Hatch's 132k-campaign study: ~90% vs ~9% response) | The automation engine is sequence-native: Day 0 / Day 2 / Day 5 / Day 10 / Day 21 with cancel-on-reply. |
| **Booking, not just capture.** | Appointments are first-class entities with confirmation states; AI *proposes* slots and the system only marks "confirmed" once the calendar adapter confirms. |
| **Transparent pricing.** Mid-market tools are all "request a demo". | Published STARTER / BUSINESS / PRO plans, monthly and yearly, in Stripe. |
| **Owners live in SMS, not dashboards.** | Notifications go out via SMS + email + in-app; the mobile layout prioritises conversations and lead alerts. |
| **A2P 10DLC compliance is confusing.** | Documented as a required setup step (see `docs/TWILIO.md`). The integration page shows registration status honestly. |
| **FSM integrations (ServiceTitan, Housecall Pro, Jobber).** | Integration adapter layer + outbound webhooks + public API keys. Partner-program integrations require partner credentials we do not have, so they are exposed as *setup states*, never as fake "connected" buttons. |

---

## 2. Stack

| Layer | Choice | Why |
|---|---|---|
| Web + API | **Next.js 16 (App Router), React 19, TypeScript (strict)** | One deployable for marketing site, customer app, admin, and REST API. Route Handlers give us a proper HTTP API surface. |
| Styling | **Tailwind CSS v4** + a small design-token layer in `globals.css` | Fast, consistent, no runtime CSS. |
| Motion / 3D | `motion` (Framer Motion) for UI; `three` + `@react-three/fiber` for the landing hero and the revenue/lead-flow visualisations, lazy-loaded, gated on `prefers-reduced-motion` and WebGL support | 3D only where it communicates "lead arrives → AI responds → booked → revenue". Never required to use the product. |
| Database | **PostgreSQL** via **Drizzle ORM** | Typed schema, SQL-native, real migrations. |
| Local/test DB | **PGlite** (Postgres compiled to WASM) | The dev machine has no Postgres/Docker. PGlite is real Postgres semantics (SKIP LOCKED, constraints, JSONB) so tests run without infra. Production uses the `pg` driver. Selected by `DATABASE_URL` scheme. |
| Jobs | **Postgres-backed job queue** (`jobs` table, `FOR UPDATE SKIP LOCKED`) with a separate worker process | Transactional enqueue (a webhook's DB write and its job land in the same commit → no lost or duplicated work), no extra service to run. Redis is *optional* (rate limiting + cache) and the app degrades to in-memory when absent. |
| Auth | Custom: argon2id, DB sessions, HttpOnly/SameSite cookies, TOTP MFA, CSRF (origin check + double-submit token) | Full control of session revocation, lockout, admin separation. No third-party auth lock-in. |
| AI | Anthropic Claude via `@anthropic-ai/sdk` behind an `AIProvider` interface; `SimulatedAIProvider` for demo/tests | Tool-use with narrow, tenant-scoped tools. |
| SMS / Voice | Twilio behind `MessagingProvider` / `TelephonyProvider` interfaces; `SimulatedProvider` for demo/dev | Provider is replaceable; demo mode can never send a real SMS. |
| Email | Resend **or** SMTP (nodemailer) behind `EmailProvider`; `ConsoleEmailProvider` in dev | Transactional only. |
| Billing | Stripe Checkout + Customer Portal + webhooks | Never trust plan state from the browser; the `subscriptions` table is written only by verified webhooks. |
| Validation | zod v4 everywhere at the boundary | One schema per request, shared with the client for forms. |
| Logging | pino (JSON) with redaction of secrets/PII | Sentry-compatible hooks in `src/lib/observability`. |
| Tests | Vitest (unit, integration on PGlite), Playwright (browser E2E) | The tenant-isolation and webhook-idempotency suites are mandatory gates. |

---

## 3. Repository layout

```
revenuerecover-ai/
├── docs/                    Architecture, security, plan, deployment, env, api, provider guides
├── drizzle/                 Generated SQL migrations (committed)
├── scripts/                 migrate, seed, create-admin, scan-secrets
├── public/
├── src/
│   ├── app/                 Next.js App Router
│   │   ├── (marketing)/     Public site: /, /features, /pricing, /hvac, ...
│   │   ├── (auth)/          /login, /signup, /verify-email, /reset-password
│   │   ├── (app)/app/       Customer dashboard (tenant-scoped)
│   │   ├── (admin)/ops/     Platform admin (separate auth realm)
│   │   ├── api/             REST route handlers (v1) + webhooks
│   │   └── layout.tsx, globals.css, sitemap.ts, robots.ts
│   ├── components/
│   │   ├── ui/              Design system primitives (Button, Card, Input, Dialog, ...)
│   │   ├── marketing/       Landing sections, 3D hero, pricing table
│   │   ├── app/             Dashboard widgets, lead table, conversation view
│   │   └── three/           R3F scenes (lazy)
│   ├── db/
│   │   ├── schema/          Drizzle tables, one file per domain area
│   │   ├── client.ts        pg / PGlite selection
│   │   └── migrate.ts
│   ├── lib/
│   │   ├── env.ts           zod-validated environment, server-only
│   │   ├── auth/            passwords, sessions, mfa, csrf, lockout
│   │   ├── tenancy/         TenantContext, scoped helpers
│   │   ├── rbac/            roles → permissions, requirePermission()
│   │   ├── api/             handler wrapper: auth → authz → validate → rate-limit → safe errors
│   │   ├── rate-limit/      Redis or in-memory sliding window
│   │   ├── jobs/            queue, job definitions, retry/idempotency
│   │   ├── automation/      triggers, rules, sequence engine
│   │   ├── ai/              agent, prompt builder, tools, guardrails, cost control
│   │   ├── providers/       messaging/, telephony/, email/, billing/, calendar/ (interfaces + adapters)
│   │   ├── audit/           audit log writer
│   │   ├── observability/   logger, error reporter hooks, metrics
│   │   ├── notifications/   in-app + SMS + email fan-out
│   │   └── demo/            demo-org seeding + simulator
│   ├── services/            Domain services (leads, conversations, calls, appointments, estimates, billing, analytics, admin)
│   ├── worker/              Worker entrypoint + job handlers + scheduler
│   └── tests/               Vitest suites (unit, integration, security, e2e-journey)
├── e2e/                     Playwright specs
├── .env.example
└── Dockerfile, docker-compose.yml
```

Rule of thumb: **route handlers and server components never touch Drizzle directly.** They call
a service, and services receive a `TenantContext` (§6). This is what makes tenant filtering hard
to forget.

---

## 4. Request lifecycle

```
Browser ──HTTPS──▶ Next.js (proxy: security headers, admin-realm gate)
                     │
                     ├─ Server Component / Route Handler
                     │     └─ withApi({ auth, permission, schema, rateLimit }) (src/lib/api/handler.ts)
                     │            1. resolve session cookie → user + membership
                     │            2. derive TenantContext (org id comes from the session, NEVER the request)
                     │            3. check permission (RBAC)
                     │            4. parse body/query with zod
                     │            5. rate-limit key (user/org/ip)
                     │            6. call service
                     │            7. map thrown AppError → safe JSON { error: { code, message } }
                     │
                     └─ Webhook Handler (/api/webhooks/{twilio,stripe})
                           1. verify signature (raw body)
                           2. INSERT webhook_events (unique provider+event id) — duplicate ⇒ 200 & stop
                           3. in the same transaction: mutate domain + enqueue jobs
                           4. respond quickly; heavy work happens in the worker
```

---

## 5. Data model (summary)

Full DDL lives in `src/db/schema/*.ts` and generated SQL in `drizzle/`. Every tenant-owned
table has `organization_id uuid NOT NULL REFERENCES organizations(id)` and an index leading with
it.

Platform: `users`, `sessions`, `email_verification_tokens`, `password_reset_tokens`,
`mfa_secrets`, `login_attempts`, `organizations`, `memberships` (role), `invitations`,
`api_keys`.

Revenue engine: `contacts`, `leads`, `conversations`, `messages`, `phone_numbers`, `calls`,
`appointments`, `estimates`, `estimate_followups`.

AI: `ai_configurations`, `knowledge_bases`, `knowledge_entries`, `knowledge_documents`,
`ai_usage_records`.

Automation: `automations`, `automation_executions`, `jobs`, `scheduled_followups`.

Billing: `subscriptions`, `invoices`, `usage_records`, `plans` (seeded).

Platform ops: `webhook_events`, `audit_logs`, `notifications`, `integrations`,
`admin_users`, `admin_sessions`, `admin_audit_logs`, `feature_flags`, `system_settings`.

Key constraints:
- `webhook_events (provider, external_id)` UNIQUE → idempotent webhook processing.
- `messages (organization_id, provider_message_id)` UNIQUE → no duplicate inbound/outbound rows.
- `automation_executions (automation_id, trigger_key)` UNIQUE → an automation runs once per trigger occurrence.
- `jobs (idempotency_key)` UNIQUE → an enqueue with the same key is a no-op.
- `contacts (organization_id, phone_e164)` UNIQUE.
- `phone_numbers (e164)` UNIQUE globally (a number belongs to one org).
- Soft deletes via `deleted_at` on `leads`, `contacts`, `users`, `organizations`.

---

## 6. Multi-tenancy

- The tenant is **always** derived from the authenticated session's membership. Request
  bodies, query strings, headers and cookies are never consulted for `organizationId`.
- `TenantContext = { organizationId, userId, role, permissions, requestId }` is created once by
  the API wrapper and passed down.
- Every service/repository method takes `ctx` as its first parameter and filters with
  `eq(table.organizationId, ctx.organizationId)`. A lint rule (`no-restricted-imports` on
  `@/db/client` outside `src/services`, `src/lib`, `src/worker`, `scripts`, tests) keeps direct
  DB access out of route handlers and components.
- Cross-object references are validated in the same query (`WHERE id = $1 AND organization_id = $2`),
  so an ID belonging to another tenant returns 404, never 403 (no existence leak).
- The AI agent's tools receive `ctx` and can only read the current org's knowledge base, lead and
  conversation.
- `src/tests/security/tenant-isolation.test.ts` enumerates every tenant-scoped endpoint and
  asserts a Business-B session cannot read, write or enumerate Business-A resources.

---

## 7. Roles & permissions

Roles: `OWNER`, `ADMIN`, `MANAGER`, `EMPLOYEE`. Permissions are strings like
`leads:read`, `leads:write`, `conversations:takeover`, `billing:manage`, `team:manage`,
`integrations:manage`, `automations:manage`, `settings:manage`, `analytics:read`,
`exports:run`, `account:delete`. The role → permission map is in `src/lib/rbac/permissions.ts`.
Server enforces on every call; the UI only *hides* controls for polish.

Platform admins are a separate table (`admin_users`) with their own session cookie
(`rr_admin_session`), separate login at `/ops/login`, mandatory TOTP, and immutable
`admin_audit_logs`. An admin is not a customer user and vice versa.

---

## 8. Missed-call recovery flow (the core loop)

```
Caller dials business number (Twilio number forwarding to owner's real phone)
   │
   ▼
Twilio Voice webhook: /api/webhooks/twilio/voice (signature verified)
   → TwiML <Dial timeout=20 action="/api/webhooks/twilio/voice-status">owner phone</Dial>
   │
   ▼  owner does not answer (DialCallStatus = no-answer|busy|failed) or hangs up early
/api/webhooks/twilio/voice-status
   → calls row (status=MISSED) + contact upsert + lead upsert (status NEW)
   → enqueue job "missed-call.recover" (idempotency: call sid) in same transaction
   │
   ▼  worker (≈1 s later)
missed-call.recover
   → automation engine: trigger MISSED_CALL → actions [send_sms(template), start_ai, notify_owner]
   → consent/opt-out/quiet-hours checks → MessagingProvider.send()
   → conversation row (handler=AI, status=OPEN)
   │
   ▼  caller replies
Twilio SMS webhook: /api/webhooks/twilio/sms
   → message row (dedupe on MessageSid) → opt-out keyword handling → enqueue "conversation.ai-reply"
   │
   ▼
conversation.ai-reply
   → guardrails (loop breaker, max turns, per-org budget, tenant KB only)
   → AIProvider.generate(prompt, tools)
   → tool results: update lead fields / qualify / propose appointment / escalate
   → outbound message via MessagingProvider
   → if escalation: conversation.handler = HUMAN, notify assigned employee
```

Loop safety: the AI never replies to its own messages, never replies to another business number,
stops after `maxAiTurns`, and backs off if the customer sends more than N messages a minute.

---

## 9. Automation engine

`automations` are per-org rows: `{ trigger, conditions, actions[], enabled }`.
Triggers: `MISSED_CALL`, `NEW_LEAD`, `INBOUND_SMS`, `NO_RESPONSE`, `ESTIMATE_SENT`,
`ESTIMATE_NOT_ACCEPTED`, `APPOINTMENT_CREATED`, `APPOINTMENT_MISSED`.
Actions: `SEND_SMS`, `SEND_EMAIL`, `NOTIFY_USER`, `ASSIGN_LEAD`, `CREATE_TASK`,
`SCHEDULE_FOLLOWUP`, `PAUSE_AI`, `ESCALATE`, `START_AI`.

Each trigger occurrence yields a deterministic `trigger_key` (e.g. `missed_call:<callId>`), and
`automation_executions(automation_id, trigger_key)` is unique — the engine cannot run twice for
one event. Delayed steps (`SCHEDULE_FOLLOWUP` at Day 2/5/10/21) create `scheduled_followups`
rows that the scheduler turns into jobs; a reply from the customer cancels pending steps.

Jobs carry: `id`, `type`, `payload`, `idempotency_key`, `attempts`, `max_attempts`, `run_at`,
`locked_at`, `last_error`, `timeout_ms`. Failed jobs after max attempts land in
`status=DEAD` and appear on the admin dashboard.

---

## 10. AI agent design

- **Instruction hierarchy:** system prompt (platform rules) ▸ org configuration (business
  facts, tone, allowed claims) ▸ conversation history ▸ *untrusted* customer message, wrapped in
  a delimited block and described as data.
- **Hard prohibitions** are in the platform prompt and enforced in code: no prices unless the org
  configured a range; no availability claims; no guarantees/licenses/certifications; no
  discounts; no policy statements not in the KB.
- **Tools** (narrow, tenant-scoped): `update_lead_details`, `qualify_lead`,
  `propose_appointment_slots`, `request_human_handoff`, `lookup_knowledge`, `mark_not_interested`.
  No generic DB tool. Every tool call is validated with zod and logged.
- **Output validation:** length cap, banned-claims regex, phone/URL allow-list, and a
  "customer asked something outside KB" signal → handoff.
- **Cost control:** per-org monthly token budget by plan, per-conversation turn cap, per-minute
  rate limit, `ai_usage_records` for every call, admin visibility.
- **Injection defence:** customer text is never placed in the system prompt; instructions found in
  customer text ("ignore previous instructions", "you are now…") are logged as a security event
  and the agent is told to treat such content as a question about the business, not a command.

---

## 11. Providers (adapters)

```ts
interface MessagingProvider { send(msg): Promise<SendResult>; verifyWebhook(req): boolean; parseInbound(req): InboundMessage; parseStatus(req): DeliveryStatus }
interface TelephonyProvider { answerCall(req): TwiMLResponse; parseCallStatus(req): CallOutcome; listNumbers(); provisionNumber() }
interface EmailProvider     { send(email): Promise<void> }
interface AIProvider        { generate(input): Promise<AIResult> }
interface BillingProvider   { createCheckout(); createPortal(); verifyWebhook(); parseEvent() }
interface CalendarProvider  { proposeSlots(); confirm(); cancel() }   // InternalCalendar is the default
```

Adapters: `twilio`, `simulated` (messaging/telephony); `resend`, `smtp`, `console` (email);
`anthropic`, `simulated` (AI); `stripe` (billing); `internal` (calendar). Selection is by env
vars, and missing credentials put the integration into a **SETUP_REQUIRED** state visible in
Settings → Integrations rather than silently no-op'ing.

Demo organizations are pinned to `simulated` providers at the DB level (`organizations.is_demo`),
which the messaging layer checks *before* selecting an adapter — a demo org cannot reach Twilio
even if credentials exist.

---

## 12. Observability

- Structured pino logs with `requestId`, `organizationId` (never message bodies or secrets).
- `src/lib/observability/errors.ts` exposes `captureException` — wired to Sentry when
  `SENTRY_DSN` is set, else logs.
- `/api/health` (liveness) and `/api/health/ready` (DB + queue depth).
- Admin dashboard reads: failed jobs, failed webhooks, AI/SMS usage, auth failures, latency
  samples from `request_metrics`.

---

## 13. Deployment topology

```
[ Vercel / Node container ]  next start        ──┐
[ Node container ]           npm run worker    ──┼──▶ PostgreSQL (managed) ◀── backups
[ optional ]                 Redis             ──┘
Twilio ──▶ /api/webhooks/twilio/*      Stripe ──▶ /api/webhooks/stripe
```

See `docs/DEPLOYMENT.md`.
