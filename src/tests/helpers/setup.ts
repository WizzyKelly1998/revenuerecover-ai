// Runs before every test file. Each file gets its own in-memory PGlite database.
(process.env as Record<string, string>).NODE_ENV = "test";
process.env.DATABASE_URL = "pglite://memory";
process.env.APP_URL = "http://localhost:3000";
process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef0123456789";
process.env.APP_ENCRYPTION_KEY = "test-encryption-key-0123456789abcdef0123456789";
process.env.EMAIL_PROVIDER = "console";
process.env.MESSAGING_PROVIDER = "simulated";
process.env.AI_PROVIDER = "simulated";
process.env.DEMO_ENABLED = "true";
process.env.LOG_LEVEL = "silent";
process.env.REQUEST_METRICS_SAMPLE_RATE = "0";

import { beforeAll, afterAll } from "vitest";
import { closeDb, runMigrations } from "@/db/client";

beforeAll(async () => {
  await runMigrations();
});

afterAll(async () => {
  await closeDb();
});
