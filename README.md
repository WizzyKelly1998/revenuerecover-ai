# RevenueRecover AI

> Turn missed calls into booked customers.

A production-grade, multi-tenant SaaS for U.S. home-service businesses (HVAC, plumbing, roofing,
electrical, landscaping, remodeling). When a business misses a call, RevenueRecover texts the caller
back within seconds, runs a guard-railed two-way conversation to qualify the job, proposes
appointment windows the business confirms, chases unanswered estimates on a schedule, and shows
recovered revenue on a dashboard.

- **Stack:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind v4 · Drizzle ORM ·
  PostgreSQL (PGlite locally) · Postgres-backed job queue · Twilio · Anthropic Claude · Stripe ·
  Resend/SMTP · Vitest · Playwright.
- **Docs:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/SECURITY.md`](docs/SECURITY.md) ·
  [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) · [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md) ·
  [`docs/API.md`](docs/API.md) · [`docs/TWILIO.md`](docs/TWILIO.md) · [`docs/STRIPE.md`](docs/STRIPE.md) · [`docs/GOOGLE_AUTH.md`](docs/GOOGLE_AUTH.md) ·
  [`docs/AI.md`](docs/AI.md) · [`docs/EMAIL.md`](docs/EMAIL.md) · [`docs/OPERATIONS.md`](docs/OPERATIONS.md)

---

## 1. Run it locally (five minutes, no infrastructure)

Requirements: Node.js 20.9+ (tested on 24), npm.

```bash
npm install
cp env.example .env        # defaults use PGlite + simulated SMS/AI + console email
npm run db:seed             # creates owner@example.com / DevPassword123 (+ demo workspace) and admin@example.com / AdminPassword123
npm run dev                 # http://localhost:3000  (job worker runs embedded in dev)
```

Sign in at `/login`. The seeded account opens a **demo workspace**: sample leads, conversations and
revenue, and a Demo page that replays realistic customer scenarios through the exact code path real
Twilio webhooks use — with a simulated provider, so nothing reaches a phone.

Platform admin console: `/ops/login` (`admin@example.com` / `AdminPassword123`; you will enrol MFA on
first sign-in — scan the QR code with any authenticator app).

> With PGlite (the default local database) only one process may open the database. Stop `npm run
> dev` before running `npm run db:seed`, `npm run admin:create` or `npm run db:migrate`. If PGlite
> ever refuses to open after a crash (`Aborted()`), delete `.data/pglite` and re-seed; it is a
> throwaway development database.

## 2. Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server (Turbopack) with the embedded worker |
| `npm run build` / `npm start` | Production build (standalone) / serve it |
| `npm run worker` | Standalone job worker (production with PostgreSQL) |
| `npm run db:generate` | Generate a SQL migration from schema changes (`drizzle/`) |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |
| `npm run db:seed` | Development seed (refuses to run in production) |
| `npm run admin:create -- <email> <password> [name] [role]` | Create the first platform administrator (further admins are invited from `/ops/team`) |
| `npm run test` | Vitest: unit, integration, security (tenant isolation, authz, webhooks, billing) |
| `npm run test:e2e` | Playwright browser journey (`e2e/`) |
| `npm run typecheck` / `npm run lint` | TypeScript strict / ESLint |
| `npm run secrets:scan` | Fails if credential-shaped strings are found in the tree |
| `npm run check` | typecheck + lint + tests |

## 3. Going live: what you need to provide

Nothing in the product pretends to work without credentials. Each integration sits in a clear
"setup required" state until configured, and the docs tell you exactly where to get each value:

1. **PostgreSQL** — any managed provider (Neon, Supabase, RDS, Railway). `docs/DEPLOYMENT.md`.
2. **Twilio** — account SID, auth token, a phone number, A2P 10DLC registration. `docs/TWILIO.md`.
3. **Anthropic** — API key for the assistant. `docs/AI.md`.
4. **Stripe** — secret key, webhook secret, six price IDs. `docs/STRIPE.md`.
5. **Email** — Resend API key or SMTP credentials. `docs/EMAIL.md`.
6. **Google sign-in** — OAuth client ID + secret so customers can sign up with Google. `docs/GOOGLE_AUTH.md`.
7. **Domain + hosting** — Vercel/Render/Fly/Docker. `docs/DEPLOYMENT.md`.

## 4. Repository map

See `docs/ARCHITECTURE.md` §3. Short version: `src/app` (routes + API), `src/services` (all business
logic, tenant-scoped), `src/lib` (auth, tenancy, jobs, automation engine, AI agent, providers),
`src/worker` (job handlers + scheduler), `src/db` (Drizzle schema), `src/tests` (Vitest), `e2e`
(Playwright), `docs`.

## 5. Production checklist

| Area | Status |
|---|---|
| Frontend / backend / database | ✅ Next.js app + REST API + Drizzle/Postgres, migrations in `drizzle/` |
| Authentication | ✅ argon2id, DB sessions, email verification, reset, lockout, TOTP MFA, CSRF, session revocation, Google sign-in (OIDC + PKCE) |
| Authorization & multi-tenancy | ✅ RBAC (OWNER/ADMIN/MANAGER/EMPLOYEE), tenant from session only, automated cross-tenant tests |
| Admin console | ✅ Separate realm, mandatory MFA, owner/support/read-only roles with invitations from `/ops/team`, append-only audit log, metrics, jobs/webhooks/flags/settings |
| Billing | ✅ Stripe Checkout + Portal + verified webhooks + plan limits (requires your Stripe keys) |
| Phone / SMS | ✅ Twilio adapter with signature verification, opt-out enforcement, idempotent webhooks (requires your Twilio account) |
| Email | ✅ Resend / SMTP / console adapters, templates |
| AI assistant | ✅ Claude via tool-use with narrow tenant-scoped tools, prompt-injection defence, output validation, cost caps (requires your Anthropic key) |
| Human handoff | ✅ Take over / hand back / pause / assign / resolve, visible AI-vs-human state |
| Missed-call workflow | ✅ Call → forward → no-answer → text-back → AI → qualify → notify → appointment request → confirm → revenue |
| Leads / appointments / estimates | ✅ Full CRM, timeline, calendar with confirmations, estimate follow-up sequences |
| Automation engine | ✅ Per-org rules, exactly-once per event, sequences, logs, retries |
| Analytics & notifications | ✅ Dashboard + analytics page; in-app + email + SMS fan-out with preferences |
| Mobile / accessibility / SEO | ✅ Dedicated mobile navigation, keyboard-friendly primitives, reduced-motion, metadata, OG, JSON-LD, sitemap, robots |
| Error handling / logging / rate limits / headers | ✅ Safe API errors, pino with redaction, sliding-window limits, CSP/HSTS/etc. in `src/proxy.ts` |
| Tests | ✅ 44 Vitest tests incl. tenant isolation, webhook replay and Google sign-in; Playwright journey in `e2e/` (passing) |
| Legal | ⚠️ Terms/Privacy are structured drafts — **counsel must review**. TCPA / A2P 10DLC / state privacy law depend on your usage (see `docs/SECURITY.md` §2.12). |
| Pen-test | ⚠️ Not performed on this release (stated honestly on `/security`). |

## 6. License

Proprietary. © RevenueRecover AI.
