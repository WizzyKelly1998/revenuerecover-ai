# Environment variables

All variables are validated at startup by `src/lib/env.ts` (zod). A missing required variable
fails fast with a readable message. Nothing here is ever sent to the browser; `env.ts` throws if it
is evaluated in a client bundle.

| Variable | Required | Scope | Description |
|---|---|---|---|
| `NODE_ENV` | yes | all | `development` / `test` / `production` |
| `APP_URL` | yes | all | Public origin, e.g. `https://app.example.com`. Drives cookie `Secure`, CSRF origin checks, email links |
| `APP_NAME` | no | all | Display name (default "RevenueRecover AI") |
| `DATABASE_URL` | yes | all | `postgres://…` (production) or `pglite://<dir>` / `pglite://memory` (dev/test). PGlite is rejected in production |
| `DATABASE_SSL` | no | prod | `true` for managed Postgres requiring SSL (node-postgres driver) |
| `DATABASE_DRIVER` | no | all | `auto` (default: Neon serverless driver for `*.neon.tech` hosts, node-postgres otherwise), `pg`, or `neon`. The Neon driver talks WebSocket over 443, which suits Vercel and networks that block port 5432 |
| `SESSION_SECRET` | yes | all | ≥32 chars. HMAC for signed values |
| `APP_ENCRYPTION_KEY` | yes | all | ≥32 chars. AES-256-GCM key (derived via SHA-256) for MFA secrets and integration secrets. Do not rotate casually |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | all | Enables "Continue with Google". Redirect URI is `<APP_URL>/api/auth/google/callback`. `docs/GOOGLE_AUTH.md` |
| `EMAIL_PROVIDER` | no | all | `console` (default) / `resend` / `smtp` |
| `EMAIL_FROM` | prod | all | Sender identity |
| `RESEND_API_KEY` | if resend | all | |
| `SMTP_HOST/PORT/USER/PASS/SECURE` | if smtp | all | |
| `MESSAGING_PROVIDER` | no | all | `simulated` (default) / `twilio` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | if twilio | all | Auth token also verifies webhook signatures |
| `TWILIO_MESSAGING_SERVICE_SID` | no | all | Send via a Messaging Service (A2P 10DLC) |
| `TWILIO_WEBHOOK_BASE_URL` | no | all | Public base for webhooks when it differs from `APP_URL` (ngrok) |
| `AI_PROVIDER` | no | all | `simulated` (default) / `anthropic` |
| `ANTHROPIC_API_KEY` | if anthropic | all | |
| `ANTHROPIC_MODEL` | no | all | default `claude-opus-5` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | to bill | all | Checkout is disabled until both exist |
| `STRIPE_PRICE_*` | to bill | all | Six price ids |
| `REDIS_URL` | no | prod | Shared rate limiting across instances |
| `SENTRY_DSN` | no | prod | Hook for error reporting (`src/lib/observability/errors.ts`) |
| `ADMIN_IP_ALLOWLIST` | no | prod | Comma-separated IPs/CIDRs for `/ops` and `/api/admin` |
| `LOG_LEVEL` | no | all | pino level; `silent` in tests |
| `REQUEST_METRICS_SAMPLE_RATE` | no | all | 0–1, default 0.1 |
| `WORKER_MODE` | no | prod | `separate` (default) or `embedded` (worker inside web process). PGlite is always embedded |
| `WORKER_CONCURRENCY`, `WORKER_POLL_INTERVAL_MS` | no | all | Worker tuning |
| `DEMO_ENABLED` | no | all | Allow users to create a simulated demo workspace |

## Secrets hygiene

- `.env`, `.env.*` are git-ignored; only `.env.example` is committed.
- `npm run secrets:scan` fails CI if a credential-shaped string appears in the tree.
- If a secret ever leaks: rotate it at the provider (Twilio auth token → regenerate; Stripe key →
  roll; Anthropic key → delete/create; Resend key → delete/create), update the environment, redeploy.
  For `SESSION_SECRET` rotation all users are signed out; for `APP_ENCRYPTION_KEY` users must re-enrol
  MFA and re-create integration secrets.
