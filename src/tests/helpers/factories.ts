import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { createOrganization } from "@/services/organization.service";
import type { TenantContext } from "@/lib/tenancy/context";
import type { Role } from "@/lib/rbac/permissions";

let counter = 0;
export function uniq(prefix = "x") {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter}`;
}

export async function createUser(opts: { email?: string; password?: string; verified?: boolean } = {}) {
  const db = await getDb();
  const email = opts.email ?? `${uniq("user")}@example.com`;
  const password = opts.password ?? "CorrectHorse42!";
  const [user] = await db
    .insert(schema.users)
    .values({ email, passwordHash: await hashPassword(password), firstName: "Test", lastName: "User", emailVerifiedAt: opts.verified === false ? null : new Date() })
    .returning();
  return { user, password };
}

/** Full tenant fixture: user + org (+ active simulated number) + OWNER context + session cookie token. */
export async function createTenant(opts: { name?: string; withNumber?: boolean; role?: Role; isDemo?: boolean } = {}) {
  const { user, password } = await createUser();
  const org = await createOrganization(user.id, { name: opts.name ?? uniq("Biz "), industry: "HVAC", timezone: "America/Chicago" }, { ip: "127.0.0.1", userAgent: "vitest", isDemo: opts.isDemo });
  const db = await getDb();
  if (opts.role && opts.role !== "OWNER") await db.update(schema.memberships).set({ role: opts.role }).where(eq(schema.memberships.userId, user.id));
  let number: typeof schema.phoneNumbers.$inferSelect | null = null;
  if (opts.withNumber !== false) {
    [number] = await db.insert(schema.phoneNumbers).values({ organizationId: org.id, e164: `+1512555${String(1000 + (counter % 9000)).padStart(4, "0")}`, provider: "SIMULATED", status: "ACTIVE", forwardingPhone: "+15125550001" }).returning();
  }
  const { token } = await createSession({ userId: user.id, activeOrganizationId: org.id, ipAddress: "127.0.0.1", userAgent: "vitest", mfaVerified: false });
  const ctx: TenantContext = { organizationId: org.id, userId: user.id, role: opts.role ?? "OWNER", requestId: "test", ipAddress: "127.0.0.1", userAgentHash: null, isDemo: org.isDemo, actorLabel: "Test User" };
  return { user, password, org, number, ctx, sessionToken: token };
}

export async function addMember(orgId: string, role: Role) {
  const { user, password } = await createUser();
  const db = await getDb();
  await db.insert(schema.memberships).values({ organizationId: orgId, userId: user.id, role });
  const { token } = await createSession({ userId: user.id, activeOrganizationId: orgId, ipAddress: "127.0.0.1", userAgent: "vitest", mfaVerified: false });
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, orgId) });
  const ctx: TenantContext = { organizationId: orgId, userId: user.id, role, requestId: "test", ipAddress: "127.0.0.1", userAgentHash: null, isDemo: org?.isDemo ?? false, actorLabel: "Member" };
  return { user, password, ctx, sessionToken: token };
}
