import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { fingerprint, randomToken, sha256 } from "@/lib/crypto";
import type { TenantContext } from "@/lib/tenancy/context";
import { SYSTEM_USER_ID } from "@/lib/tenancy/context";

export const API_KEY_PREFIX = "rr_live_";

/** Creates a key. The plaintext is returned exactly once. */
export async function createApiKey(opts: { organizationId: string; name: string; createdByUserId: string; scopes?: string[] }) {
  const db = await getDb();
  const secret = randomToken(32);
  const plaintext = `${API_KEY_PREFIX}${secret}`;
  const prefix = plaintext.slice(0, API_KEY_PREFIX.length + 8);
  const [row] = await db
    .insert(schema.apiKeys)
    .values({
      organizationId: opts.organizationId,
      name: opts.name,
      keyHash: sha256(plaintext),
      prefix,
      scopes: opts.scopes ?? ["leads:write", "leads:read"],
      createdByUserId: opts.createdByUserId,
    })
    .returning();
  return { plaintext, key: row };
}

/**
 * Resolve a bearer API key into a tenant context. API keys act as MANAGER-level automation
 * principals; the `scopes` column is reserved for finer control and is enforced on the routes
 * that read it (public lead intake).
 */
export async function resolveApiKey(
  plaintext: string,
  meta: { requestId: string; ip: string | null; userAgent: string | null },
): Promise<TenantContext | null> {
  if (!plaintext.startsWith(API_KEY_PREFIX) || plaintext.length < 40) return null;
  const db = await getDb();
  const key = await db.query.apiKeys.findFirst({
    where: and(eq(schema.apiKeys.keyHash, sha256(plaintext)), isNull(schema.apiKeys.revokedAt)),
  });
  if (!key) return null;
  const org = await db.query.organizations.findFirst({
    where: and(eq(schema.organizations.id, key.organizationId), isNull(schema.organizations.deletedAt)),
    columns: { id: true, isDemo: true },
  });
  if (!org) return null;
  await db.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, key.id));
  return {
    organizationId: org.id,
    userId: key.createdByUserId ?? SYSTEM_USER_ID,
    role: "MANAGER",
    requestId: meta.requestId,
    ipAddress: meta.ip,
    userAgentHash: fingerprint(meta.userAgent),
    isDemo: org.isDemo,
    actorLabel: `API key ${key.prefix}…`,
  };
}
