import { and, eq, lte, sql } from "drizzle-orm";
import { getDb, schema, type DbOrTx } from "@/db/client";
import { logger } from "@/lib/observability/logger";

/**
 * Postgres-backed job queue.
 *
 * - `enqueue` can run inside the caller's transaction so domain writes and their follow-up work
 *   commit atomically (a webhook that inserts a call and enqueues the text-back cannot lose one).
 * - `idempotencyKey` is UNIQUE: enqueueing the same key twice is a no-op.
 * - Workers claim with `FOR UPDATE SKIP LOCKED`, so many workers can run concurrently.
 * - Retries use exponential backoff; after `maxAttempts` the job is marked DEAD for admin review.
 */

export type JobType =
  | "missed-call.recover"
  | "conversation.ai-reply"
  | "sms.send"
  | "followup.send"
  | "notification.deliver"
  | "email.send"
  | "automation.run"
  | "estimate.followups"
  | "appointment.reminders"
  | "appointment.detect-missed"
  | "knowledge.process-document"
  | "export.generate"
  | "privacy.purge"
  | "billing.expire-trials"
  | "webhook.outbound"
  | "demo.simulate"
  | "maintenance.cleanup";

export interface EnqueueOptions {
  type: JobType;
  payload: Record<string, unknown>;
  organizationId?: string | null;
  idempotencyKey?: string;
  runAt?: Date;
  priority?: number;
  maxAttempts?: number;
  timeoutMs?: number;
}

export type JobRow = typeof schema.jobs.$inferSelect;

export async function enqueue(opts: EnqueueOptions, db?: DbOrTx): Promise<{ id: string; created: boolean }> {
  const d = db ?? (await getDb());
  const rows = await d
    .insert(schema.jobs)
    .values({
      type: opts.type,
      payload: opts.payload,
      organizationId: opts.organizationId ?? null,
      idempotencyKey: opts.idempotencyKey ?? null,
      runAt: opts.runAt ?? new Date(),
      priority: opts.priority ?? 0,
      maxAttempts: opts.maxAttempts ?? 5,
      timeoutMs: opts.timeoutMs ?? 60_000,
    })
    .onConflictDoNothing({ target: schema.jobs.idempotencyKey })
    .returning({ id: schema.jobs.id });
  if (rows.length) return { id: rows[0].id, created: true };
  const existing = await d.query.jobs.findFirst({ where: eq(schema.jobs.idempotencyKey, opts.idempotencyKey!), columns: { id: true } });
  return { id: existing?.id ?? "", created: false };
}

/** Claim up to `limit` ready jobs for this worker. */
export async function claimJobs(workerId: string, limit: number): Promise<JobRow[]> {
  const db = await getDb();
  const rows = await db.execute(sql`
    with next as (
      select id from ${schema.jobs}
      where status = 'PENDING' and run_at <= now()
      order by priority desc, run_at asc
      limit ${limit}
      for update skip locked
    )
    update ${schema.jobs} j
    set status = 'RUNNING', locked_at = now(), locked_by = ${workerId}, attempts = j.attempts + 1
    from next where j.id = next.id
    returning j.*
  `);
  const list = (rows as unknown as { rows?: unknown[] }).rows ?? (rows as unknown as unknown[]);
  return (list as Array<Record<string, unknown>>).map(mapRow);
}

function mapRow(r: Record<string, unknown>): JobRow {
  const ts = (v: unknown) => (v ? new Date(v as string) : null);
  return {
    id: r.id as string,
    type: r.type as string,
    payload: (r.payload ?? {}) as Record<string, unknown>,
    organizationId: (r.organization_id as string | null) ?? null,
    idempotencyKey: (r.idempotency_key as string | null) ?? null,
    status: r.status as JobRow["status"],
    priority: Number(r.priority),
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    timeoutMs: Number(r.timeout_ms),
    runAt: ts(r.run_at)!,
    lockedAt: ts(r.locked_at),
    lockedBy: (r.locked_by as string | null) ?? null,
    lastError: (r.last_error as string | null) ?? null,
    completedAt: ts(r.completed_at),
    createdAt: ts(r.created_at)!,
  };
}

export async function completeJob(id: string): Promise<void> {
  const db = await getDb();
  await db.update(schema.jobs).set({ status: "COMPLETED", completedAt: new Date(), lockedAt: null, lockedBy: null }).where(eq(schema.jobs.id, id));
}

export function backoffMs(attempt: number): number {
  // 5s, 20s, 80s, 320s, ... capped at 30 min, with jitter.
  const base = Math.min(30 * 60_000, 5_000 * 4 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

export async function failJob(job: JobRow, error: unknown, opts: { retryable?: boolean } = {}): Promise<void> {
  const db = await getDb();
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const retryable = opts.retryable ?? true;
  const dead = !retryable || job.attempts >= job.maxAttempts;
  await db
    .update(schema.jobs)
    .set({
      status: dead ? "DEAD" : "PENDING",
      lastError: message.slice(0, 2000),
      runAt: dead ? job.runAt : new Date(Date.now() + backoffMs(job.attempts)),
      lockedAt: null,
      lockedBy: null,
    })
    .where(eq(schema.jobs.id, job.id));
  if (dead) logger.error({ jobId: job.id, type: job.type, attempts: job.attempts, message }, "job dead");
}

/** Recover jobs whose worker died mid-run (locked longer than their timeout). */
export async function releaseStaleJobs(): Promise<number> {
  const db = await getDb();
  const rows = await db
    .update(schema.jobs)
    .set({ status: "PENDING", lockedAt: null, lockedBy: null, lastError: "released: stale lock" })
    .where(and(eq(schema.jobs.status, "RUNNING"), lte(sql`locked_at + (timeout_ms || ' milliseconds')::interval`, sql`now()`)))
    .returning({ id: schema.jobs.id });
  return rows.length;
}

export async function retryDeadJob(id: string): Promise<void> {
  const db = await getDb();
  await db.update(schema.jobs).set({ status: "PENDING", attempts: 0, runAt: new Date(), lastError: null }).where(and(eq(schema.jobs.id, id), eq(schema.jobs.status, "DEAD")));
}

export async function queueStats() {
  const db = await getDb();
  const rows = await db.select({ status: schema.jobs.status, count: sql<number>`count(*)::int` }).from(schema.jobs).groupBy(schema.jobs.status);
  const out: Record<string, number> = { PENDING: 0, RUNNING: 0, COMPLETED: 0, FAILED: 0, DEAD: 0 };
  for (const r of rows) out[r.status] = r.count;
  return out;
}
