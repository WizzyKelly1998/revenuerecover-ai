import { getDb, schema } from "@/db/client";
import { logger } from "./logger";

const SAMPLE_RATE = Number(process.env.REQUEST_METRICS_SAMPLE_RATE ?? "0.1");

/** Sampled request metrics for the admin health view. Never throws. */
export async function recordRequestMetric(m: {
  route: string;
  method: string;
  statusCode: number;
  durationMs: number;
  organizationId: string | null;
}): Promise<void> {
  const alwaysRecord = m.statusCode >= 500 || m.durationMs > 2000;
  if (!alwaysRecord && Math.random() > SAMPLE_RATE) return;
  try {
    const db = await getDb();
    await db.insert(schema.requestMetrics).values(m);
  } catch (err) {
    logger.debug({ err }, "metric write failed");
  }
}
