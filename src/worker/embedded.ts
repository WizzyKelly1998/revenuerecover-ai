import { Worker } from "./runner";
import { logger } from "@/lib/observability/logger";

/**
 * Runs the job worker inside the web server process when:
 *   - DATABASE_URL uses PGlite (embedded, single-process database), or
 *   - WORKER_MODE=embedded (single-container deployments).
 * With PostgreSQL the recommended production topology is a separate `npm run worker` process.
 */
export async function startEmbeddedWorker(): Promise<void> {
  const url = process.env.DATABASE_URL ?? "pglite://.data/pglite";
  const embedded = process.env.WORKER_MODE === "embedded" || url.startsWith("pglite://");
  if (!embedded) return;
  const g = globalThis as unknown as { __rrWorker?: Worker };
  if (g.__rrWorker) return;
  const worker = new Worker({ concurrency: Number(process.env.WORKER_CONCURRENCY ?? 2), pollIntervalMs: Number(process.env.WORKER_POLL_INTERVAL_MS ?? 1000) });
  g.__rrWorker = worker;
  logger.info({ mode: "embedded" }, "starting embedded job worker");
  void worker.runForever();
  const stop = () => worker.stop();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
