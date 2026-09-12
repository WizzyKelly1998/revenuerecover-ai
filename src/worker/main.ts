import "../../scripts/_load-env";
import { closeDb, runMigrations } from "@/db/client";
import { env } from "@/lib/env";
import { logger } from "@/lib/observability/logger";
import { Worker } from "./runner";

/**
 * Background worker entrypoint: `npm run worker`. Runs migrations (safe: idempotent), then
 * processes jobs until SIGTERM/SIGINT, finishing in-flight work before exit.
 */
async function main() {
  const e = env();
  if (e.DATABASE_URL.startsWith("pglite://")) {
    logger.fatal("PGlite is single-process: the worker runs embedded inside the web server in that mode (see src/instrumentation.ts). Start `npm run dev` only, or set DATABASE_URL to PostgreSQL to run a separate worker.");
    process.exit(1);
  }
  await runMigrations();
  const worker = new Worker({ concurrency: e.WORKER_CONCURRENCY, pollIntervalMs: e.WORKER_POLL_INTERVAL_MS });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "worker shutting down");
    worker.stop();
    setTimeout(() => process.exit(1), 30_000).unref();
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  await worker.runForever();
  await closeDb();
  process.exit(0);
}

main().catch((err) => {
  logger.fatal({ err }, "worker crashed");
  process.exit(1);
});
