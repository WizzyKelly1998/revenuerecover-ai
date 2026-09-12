# Deployment

The app is a standard Node.js server (`next start` on the standalone build) plus a background
worker that shares the same codebase. Both connect to PostgreSQL. Redis is optional.

```
                 ┌──────────────────────┐
  Internet ─────▶│  web  (next start)   │──┐
                 └──────────────────────┘  │      ┌──────────────┐
                 ┌──────────────────────┐  ├─────▶│  PostgreSQL  │◀── nightly backups
  cron-free ────▶│  worker (npm run     │──┘      └──────────────┘
  (self-scheduling)│  worker)           │──────▶ Twilio / Anthropic / Stripe / email
                 └──────────────────────┘
```

Twilio and Stripe call **the web service** at `/api/webhooks/*`. The web service must be reachable
over HTTPS on a stable public domain.

## 1. One-time preparation

1. **Domain** — pick the production domain (e.g. `app.yourdomain.com`). `APP_URL` must match it exactly
   (scheme + host); cookies, CSRF and email links depend on it.
2. **PostgreSQL** — create a database (Neon, Supabase, RDS, Railway, Fly Postgres…). Copy the
   connection string to `DATABASE_URL`; set `DATABASE_SSL=true` for managed providers.
3. **Secrets** — generate `SESSION_SECRET` and `APP_ENCRYPTION_KEY` (`openssl rand -base64 48` each).
   Rotating `APP_ENCRYPTION_KEY` invalidates stored MFA secrets and integration secrets, so treat it
   as permanent.
4. **Providers** — follow `docs/TWILIO.md`, `docs/STRIPE.md`, `docs/AI.md`, `docs/EMAIL.md`.
5. Fill every "REQUIRED" variable from `.env.example` into your host's secret store.

## 2. Option A — Vercel (web) + a worker host

Vercel runs the Next.js app well but cannot run a long-lived worker process.

1. Import the repository into Vercel. Framework: Next.js. Build command: `npm run build`.
2. Add all environment variables (production scope). `WORKER_MODE=separate`.
3. Run migrations from your machine or CI against the production database:
   `DATABASE_URL=postgres://… npm run db:migrate`.
4. Run the worker somewhere that keeps a process alive (Railway, Render background worker, Fly
   machine, a small VM): same repo, same env vars, start command `npm run worker`.
5. Point Twilio and Stripe webhooks at `https://<your-domain>/api/webhooks/...` (see provider docs).
6. Create the first admin: `DATABASE_URL=… npm run admin:create -- you@company.com "StrongPassword123" "Your Name" SUPER_ADMIN`.

## 3. Option B — Docker (web + worker + Postgres anywhere)

```bash
docker compose -f docker-compose.yml up -d --build
```

`docker-compose.yml` starts Postgres, runs migrations, the web service and the worker. For a single
small container you can instead set `WORKER_MODE=embedded` on the web service and skip the worker
container (the worker then runs inside the web process — fine for low volume).

The `Dockerfile` produces the Next.js standalone output; the same image runs both roles:

```bash
docker run --env-file .env.production -p 3000:3000 revenuerecover            # web
docker run --env-file .env.production revenuerecover npm run worker            # worker
docker run --env-file .env.production revenuerecover npm run db:migrate        # migrate
```

## 4. Option C — Render / Railway / Fly

- Web service: build `npm run build`, start `npm run start`, health check path `/api/health`.
- Background worker: start `npm run worker`.
- Pre-deploy command (or release phase): `npm run db:migrate`.

## 5. Health checks & graceful shutdown

- `GET /api/health` → liveness (200).
- `GET /api/health?ready=1` → readiness: database reachable and queue not backed up (503 when
  degraded). Use it for load-balancer checks.
- The worker handles `SIGTERM`/`SIGINT`: stops claiming jobs, finishes in-flight work (up to 30 s),
  then exits. Jobs still locked by a dead worker are released automatically after their timeout.

## 6. Database migrations

Migrations live in `drizzle/` and are generated from `src/db/schema/*.ts` with `npm run
db:generate`. Apply with `npm run db:migrate` (idempotent — safe to run on every deploy). Never edit
applied migration files; add a new one.

## 7. Backups

See `docs/OPERATIONS.md` §Backups. Short version: enable your provider's automated daily snapshots
with ≥7-day retention and point-in-time recovery if offered; test a restore quarterly.

## 8. Scaling notes

- Multiple web instances are fine. Set `REDIS_URL` so rate limits are shared; without Redis limits
  are per instance (documented in `docs/SECURITY.md`).
- Multiple workers are fine: job claiming uses `FOR UPDATE SKIP LOCKED`; recurring jobs are keyed by
  time bucket so only one instance enqueues each.
- Postgres connection pool defaults to 10 per process (`src/db/client.ts`).

## 9. Post-deploy smoke test

1. `/api/health?ready=1` returns `{"status":"ok"}`.
2. Sign up, receive the verification email, create a business, complete onboarding.
3. Connect a Twilio number; call it from a mobile, do not answer; confirm the text-back arrives and
   the conversation appears under `/app/conversations`.
4. Reply from the mobile; confirm the assistant answers and the lead updates.
5. Choose a plan under Settings → Billing with a Stripe test card; confirm `subscriptions.status`
   becomes `ACTIVE` after the webhook.
6. Sign in to `/ops` and check the overview shows the business, no failed jobs, no failed webhooks.
