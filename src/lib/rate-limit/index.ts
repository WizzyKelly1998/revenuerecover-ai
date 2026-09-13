import { env } from "@/lib/env";
import { logger } from "@/lib/observability/logger";

/**
 * Sliding-window rate limiter. Uses Redis when REDIS_URL is set, otherwise an in-process map
 * (documented limitation: per-instance when scaled horizontally without Redis).
 */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export interface RateLimitRule {
  /** Max hits per window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

interface Store {
  hit(key: string, rule: RateLimitRule, now: number): Promise<RateLimitResult>;
  reset(key: string): Promise<void>;
}

class MemoryStore implements Store {
  private buckets = new Map<string, number[]>();
  private lastSweep = 0;

  async hit(key: string, rule: RateLimitRule, now: number): Promise<RateLimitResult> {
    this.sweep(now);
    const cutoff = now - rule.windowMs;
    const arr = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);
    if (arr.length >= rule.limit) {
      this.buckets.set(key, arr);
      return { allowed: false, remaining: 0, resetAt: arr[0] + rule.windowMs };
    }
    arr.push(now);
    this.buckets.set(key, arr);
    return { allowed: true, remaining: rule.limit - arr.length, resetAt: now + rule.windowMs };
  }

  async reset(key: string) {
    this.buckets.delete(key);
  }

  private sweep(now: number) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [k, v] of this.buckets) {
      if (v.length === 0 || v[v.length - 1] < now - 3_600_000) this.buckets.delete(k);
    }
  }
}

interface RedisLike {
  multi(): { zremrangebyscore(k: string, a: number, b: number): unknown; zcard(k: string): unknown; zadd(k: string, s: number, m: string): unknown; pexpire(k: string, ms: number): unknown; exec(): Promise<Array<[unknown, unknown]> | null> };
  zrange(k: string, a: number, b: number, w: "WITHSCORES"): Promise<string[]>;
  del(k: string): Promise<number>;
}

class RedisStore implements Store {
  constructor(private client: RedisLike) {}

  async hit(key: string, rule: RateLimitRule, now: number): Promise<RateLimitResult> {
    const k = `rl:${key}`;
    const cutoff = now - rule.windowMs;
    const m = this.client.multi();
    m.zremrangebyscore(k, 0, cutoff);
    m.zcard(k);
    const res = await m.exec();
    const count = Number(res?.[1]?.[1] ?? 0);
    if (count >= rule.limit) {
      const oldest = await this.client.zrange(k, 0, 0, "WITHSCORES");
      const resetAt = oldest.length ? Number(oldest[1]) + rule.windowMs : now + rule.windowMs;
      return { allowed: false, remaining: 0, resetAt };
    }
    const w = this.client.multi();
    w.zadd(k, now, `${now}-${Math.random()}`);
    w.pexpire(k, rule.windowMs);
    await w.exec();
    return { allowed: true, remaining: rule.limit - count - 1, resetAt: now + rule.windowMs };
  }

  async reset(key: string) {
    await this.client.del(`rl:${key}`);
  }
}

let store: Store | null = null;

async function getStore(): Promise<Store> {
  if (store) return store;
  const url = env().REDIS_URL;
  if (url) {
    try {
      const { default: Redis } = await import("ioredis");
      const client = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 });
      await client.connect();
      store = new RedisStore(client as unknown as RedisLike);
      logger.info("rate-limit: using redis");
      return store;
    } catch (err) {
      logger.warn({ err }, "rate-limit: redis unavailable, falling back to memory");
    }
  }
  store = new MemoryStore();
  return store;
}

export async function rateLimit(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  const s = await getStore();
  return s.hit(key, rule, Date.now());
}

export async function resetRateLimit(key: string): Promise<void> {
  const s = await getStore();
  await s.reset(key);
}

/** Test helper. */
export function _resetRateLimitStore() {
  store = null;
}

const MIN = 60_000;
const HOUR = 60 * MIN;

export const RULES = {
  loginIp: { limit: 10, windowMs: 15 * MIN },
  loginAccount: { limit: 5, windowMs: 15 * MIN },
  signupIp: { limit: 5, windowMs: HOUR },
  passwordResetEmail: { limit: 3, windowMs: HOUR },
  passwordResetIp: { limit: 10, windowMs: HOUR },
  verifyResend: { limit: 3, windowMs: 15 * MIN },
  // 6-digit codes: 5 guesses per 15 minutes per user makes brute force impractical within the code's lifetime.
  verifyCode: { limit: 5, windowMs: 15 * MIN },
  apiSession: { limit: 600, windowMs: MIN },
  apiKey: { limit: 300, windowMs: MIN },
  smsPerConversation: { limit: 10, windowMs: MIN },
  aiPerOrg: { limit: 30, windowMs: MIN },
  webhookProvider: { limit: 600, windowMs: MIN },
  admin: { limit: 120, windowMs: MIN },
  adminLogin: { limit: 5, windowMs: 15 * MIN },
  exportsPerOrg: { limit: 5, windowMs: HOUR },
  contactForm: { limit: 5, windowMs: HOUR },
  mfaVerify: { limit: 8, windowMs: 15 * MIN },
} as const satisfies Record<string, RateLimitRule>;
