import { z } from "zod";

// Hard guard: this module must never be evaluated in a browser bundle.
if (typeof window !== "undefined") {
  throw new Error("src/lib/env.ts was imported into a client bundle. Secrets must stay on the server.");
}

/**
 * Validated server environment. The worker process (plain Node via tsx) imports this too, so we
 * use a runtime window guard instead of the `server-only` package (which throws outside a
 * React Server environment).
 *
 * Every variable is documented in docs/ENVIRONMENT.md and .env.example.
 */

const bool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  APP_NAME: z.string().default("RevenueRecover AI"),

  // Database. `postgres://` or `postgresql://` → node-postgres. `pglite://<dir>` or `pglite://memory` → PGlite.
  DATABASE_URL: z.string().min(1).default("pglite://.data/pglite"),
  DATABASE_SSL: bool,
  // auto → Neon serverless driver for *.neon.tech hosts, node-postgres otherwise.
  DATABASE_DRIVER: z.enum(["auto", "pg", "neon"]).default("auto"),

  // Optional Redis for rate limiting / caching. Absent → in-memory.
  REDIS_URL: z.string().optional(),

  // Crypto
  SESSION_SECRET: z.string().min(32),
  APP_ENCRYPTION_KEY: z.string().min(32),

  // Google sign-in (optional). Both required to enable the button.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  // Email
  EMAIL_PROVIDER: z.enum(["console", "resend", "smtp"]).default("console"),
  EMAIL_FROM: z.string().default("RevenueRecover AI <no-reply@localhost>"),
  RESEND_API_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: bool,

  // Messaging / telephony
  MESSAGING_PROVIDER: z.enum(["simulated", "twilio"]).default("simulated"),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_MESSAGING_SERVICE_SID: z.string().optional(),
  TWILIO_WEBHOOK_BASE_URL: z.string().url().optional(),

  // AI
  AI_PROVIDER: z.enum(["simulated", "anthropic"]).default("simulated"),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-opus-5"),

  // Billing
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PRICE_STARTER_MONTHLY: z.string().optional(),
  STRIPE_PRICE_STARTER_YEARLY: z.string().optional(),
  STRIPE_PRICE_BUSINESS_MONTHLY: z.string().optional(),
  STRIPE_PRICE_BUSINESS_YEARLY: z.string().optional(),
  STRIPE_PRICE_PRO_MONTHLY: z.string().optional(),
  STRIPE_PRICE_PRO_YEARLY: z.string().optional(),

  // Admin
  ADMIN_IP_ALLOWLIST: z.string().optional(),

  // Observability
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"]).default("info"),
  SENTRY_DSN: z.string().optional(),

  // Worker
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(1000),

  // Demo
  DEMO_ENABLED: bool,
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  // Hosting dashboards (Vercel, Railway) often create variables with empty values from
  // .env.example. Treat "" as unset so defaults and `.optional()` behave as documented.
  const raw: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && v !== "") raw[k] = v;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}\nSee docs/ENVIRONMENT.md`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    if (env.DATABASE_URL.startsWith("pglite://")) {
      throw new Error("PGlite is not supported in production. Set DATABASE_URL to a PostgreSQL URL.");
    }
    if (env.MESSAGING_PROVIDER === "twilio" && (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN)) {
      throw new Error("MESSAGING_PROVIDER=twilio requires TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN");
    }
    if (env.AI_PROVIDER === "anthropic" && !env.ANTHROPIC_API_KEY) {
      throw new Error("AI_PROVIDER=anthropic requires ANTHROPIC_API_KEY");
    }
  }
  return env;
}

let cached: Env | null = null;
export function env(): Env {
  if (!cached) cached = load();
  return cached;
}

/** Test helper: reset the cache after mutating process.env. */
export function resetEnvCache() {
  cached = null;
}

/** Feature availability derived from configuration. Used by the Integrations page and health checks. */
export function integrationStatus() {
  const e = env();
  return {
    messaging: {
      provider: e.MESSAGING_PROVIDER,
      configured:
        e.MESSAGING_PROVIDER === "simulated" || Boolean(e.TWILIO_ACCOUNT_SID && e.TWILIO_AUTH_TOKEN),
    },
    ai: {
      provider: e.AI_PROVIDER,
      configured: e.AI_PROVIDER === "simulated" || Boolean(e.ANTHROPIC_API_KEY),
      model: e.ANTHROPIC_MODEL,
    },
    email: {
      provider: e.EMAIL_PROVIDER,
      configured:
        e.EMAIL_PROVIDER === "console" ||
        (e.EMAIL_PROVIDER === "resend" && Boolean(e.RESEND_API_KEY)) ||
        (e.EMAIL_PROVIDER === "smtp" && Boolean(e.SMTP_HOST)),
    },
    billing: {
      provider: "stripe" as const,
      configured: Boolean(e.STRIPE_SECRET_KEY && e.STRIPE_WEBHOOK_SECRET),
      pricesConfigured: Boolean(
        e.STRIPE_PRICE_STARTER_MONTHLY && e.STRIPE_PRICE_BUSINESS_MONTHLY && e.STRIPE_PRICE_PRO_MONTHLY,
      ),
    },
    googleAuth: { configured: Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET) },
    redis: { configured: Boolean(e.REDIS_URL) },
    sentry: { configured: Boolean(e.SENTRY_DSN) },
  };
}
