import { randomUUID } from "node:crypto";
import { claimJobs, completeJob, enqueue, failJob, releaseStaleJobs, type JobRow, type JobType } from "@/lib/jobs/queue";
import { logger } from "@/lib/observability/logger";
import { captureException } from "@/lib/observability/errors";
import { handlers, NonRetryableError } from "./handlers";

/**
 * Worker loop + scheduler. Exported as a class so tests can run `tick()` deterministically and
 * the CLI entrypoint (main.ts) can run it forever with graceful shutdown.
 */
export class Worker {
  readonly id = `worker-${randomUUID().slice(0, 8)}`;
  private stopping = false;
  private inFlight = new Set<Promise<void>>();

  constructor(private opts: { concurrency: number; pollIntervalMs: number }) {}

  /** Process up to `concurrency` ready jobs once. Returns how many ran. */
  async tick(): Promise<number> {
    const free = this.opts.concurrency - this.inFlight.size;
    if (free <= 0) return 0;
    const jobs = await claimJobs(this.id, free);
    for (const job of jobs) {
      const p = this.run(job).finally(() => this.inFlight.delete(p));
      this.inFlight.add(p);
    }
    return jobs.length;
  }

  /** Drain: process until no ready jobs remain (used by tests and the demo simulator). */
  async drain(maxRounds = 50): Promise<number> {
    let total = 0;
    for (let i = 0; i < maxRounds; i++) {
      const n = await this.tick();
      await Promise.all([...this.inFlight]);
      total += n;
      if (n === 0) break;
    }
    return total;
  }

  private async run(job: JobRow): Promise<void> {
    const handler = handlers[job.type as JobType];
    const started = Date.now();
    if (!handler) {
      await failJob(job, new Error(`no handler for ${job.type}`), { retryable: false });
      return;
    }
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        handler(job),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`job timed out after ${job.timeoutMs}ms`)), job.timeoutMs);
        }),
      ]);
      await completeJob(job.id);
      logger.debug({ jobId: job.id, type: job.type, ms: Date.now() - started }, "job completed");
    } catch (err) {
      const retryable = !(err instanceof NonRetryableError);
      captureException(err, { jobId: job.id, type: job.type, attempt: job.attempts, organizationId: job.organizationId });
      await failJob(job, err, { retryable });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async runForever(): Promise<void> {
    logger.info({ worker: this.id, concurrency: this.opts.concurrency }, "worker started");
    let lastSchedule = 0;
    let lastStale = 0;
    while (!this.stopping) {
      try {
        const now = Date.now();
        if (now - lastStale > 60_000) {
          lastStale = now;
          const n = await releaseStaleJobs();
          if (n) logger.warn({ n }, "released stale jobs");
        }
        if (now - lastSchedule > 30_000) {
          lastSchedule = now;
          await scheduleRecurring();
        }
        const ran = await this.tick();
        if (ran === 0) await sleep(this.opts.pollIntervalMs);
      } catch (err) {
        captureException(err, { worker: this.id });
        await sleep(this.opts.pollIntervalMs * 5);
      }
    }
    await Promise.all([...this.inFlight]);
    logger.info({ worker: this.id }, "worker stopped");
  }

  stop() {
    this.stopping = true;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Recurring jobs are enqueued with a time-bucketed idempotency key, so any number of workers can
 * call this and exactly one job per bucket exists.
 */
const RECURRING: Array<{ type: JobType; everyMinutes: number }> = [
  { type: "estimate.followups", everyMinutes: 1 },
  { type: "appointment.reminders", everyMinutes: 15 },
  { type: "appointment.detect-missed", everyMinutes: 30 },
  { type: "billing.expire-trials", everyMinutes: 60 },
  { type: "privacy.purge", everyMinutes: 24 * 60 },
  { type: "maintenance.cleanup", everyMinutes: 60 },
];

export async function scheduleRecurring(now = new Date()): Promise<void> {
  for (const r of RECURRING) {
    const bucket = Math.floor(now.getTime() / (r.everyMinutes * 60_000));
    await enqueue({ type: r.type, payload: {}, idempotencyKey: `cron:${r.type}:${bucket}`, maxAttempts: 2, timeoutMs: 5 * 60_000, priority: -10 });
  }
}
