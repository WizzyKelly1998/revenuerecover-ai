# Implementation Plan

Each phase ends with: typecheck → lint → tests → manual review of UX/security → docs updated.
A phase is not done because it compiles.

| # | Phase | Deliverables | Gate |
|---|---|---|---|
| 0 | Foundation | Next.js 16 + TS strict + Tailwind v4; `env.ts`; logger; error types; `db/client.ts` (pg + PGlite); Drizzle schema for all entities; migrations; seed script | `npm run db:migrate` on PGlite and tests boot a fresh DB |
| 1 | Auth & tenancy | signup, email verification, login, sessions, logout, reset, lockout, MFA, CSRF, `withApi`, RBAC, `TenantContext`, audit log | auth + authz + tenant-isolation tests pass |
| 2 | Core domain | contacts, leads, conversations, messages, phone numbers, calls, appointments, estimates, notifications; REST `/api/v1/*` | API tests + IDOR tests |
| 3 | Providers & webhooks | messaging/telephony (Twilio + simulated), email (Resend/SMTP/console), billing (Stripe), AI (Anthropic + simulated); webhook handlers with signature verification and idempotency | webhook tests (bad signature, duplicate, replay) |
| 4 | Jobs, automation, AI agent | Postgres queue + worker; automation engine with sequences; AI agent with tools, guardrails, cost control; missed-call → SMS → AI → qualify → notify → appointment chain | automation + AI guardrail tests; journey test |
| 5 | Billing | plans, checkout, portal, webhook sync, usage records, plan limits enforcement | billing tests (duplicate events, status sync) |
| 6 | Customer UI | design system; app shell; dashboard; leads; lead detail/timeline; conversations (AI/HUMAN, takeover); appointments; estimates; automations; analytics; settings (all tabs); onboarding wizard; demo mode | manual UX review, responsive + a11y pass |
| 7 | Marketing site | landing (3D hero), features, how-it-works, pricing, industries ×5, security, FAQ, contact, terms, privacy; SEO (metadata, OG, JSON-LD, sitemap, robots) | Lighthouse-style sanity, reduced-motion check |
| 8 | Admin | separate realm auth + MFA; dashboard metrics; orgs/users/subscriptions management; failed jobs/webhooks; audit logs; feature flags; system config | admin auth tests, audit immutability |
| 9 | Hardening | security review of whole tree; fix findings; secrets scan; dependency audit; rate limits verified; headers verified | `npm run check` green; SECURITY.md updated with findings |
| 10 | Docs & deploy | README, DEPLOYMENT, ENVIRONMENT, API, TWILIO, STRIPE, AI, EMAIL, BACKUPS, MONITORING, TROUBLESHOOTING; Dockerfile; compose; health checks; graceful shutdown | production build passes; checklist in README completed |

## Working agreements
- Files stay under ~400 lines; split by domain.
- No route handler talks to Drizzle directly.
- No feature is "done" with a fake button. If a provider is unconfigured, the UI says so.
- Anything legal-sensitive (TCPA, 10DLC, privacy law) is documented as "requires legal review".
