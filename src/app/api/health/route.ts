import { NextResponse, type NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { queueStats } from "@/lib/jobs/queue";
import { integrationStatus } from "@/lib/env";

/**
 * GET /api/health          → liveness (always 200 while the process runs)
 * GET /api/health?ready=1  → readiness: database reachable + queue not backed up
 */
export async function GET(req: NextRequest) {
  const ready = req.nextUrl.searchParams.get("ready") === "1";
  if (!ready) return NextResponse.json({ status: "ok", time: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    const jobs = await queueStats();
    const degraded = jobs.PENDING > 5000 || jobs.DEAD > 100;
    const status = integrationStatus();
    return NextResponse.json(
      { status: degraded ? "degraded" : "ok", database: "ok", jobs, providers: { messaging: status.messaging.configured, ai: status.ai.configured, email: status.email.configured, billing: status.billing.configured } },
      { status: degraded ? 503 : 200, headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json({ status: "error", database: "unreachable", message: err instanceof Error ? err.message : "unknown" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
