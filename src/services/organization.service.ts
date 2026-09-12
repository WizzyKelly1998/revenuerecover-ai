import { and, asc, count, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema, type DbOrTx } from "@/db/client";
import type { BusinessHours } from "@/db/schema/organizations";
import { audit } from "@/lib/audit";
import { switchActiveOrganization } from "@/lib/auth/session";
import { PLAN_CATALOG, TRIAL_DAYS } from "@/lib/billing/plans";
import { fingerprint, randomToken, sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";
import { badRequest, conflict, forbidden, notFound, planLimit } from "@/lib/errors";
import { canAssignRole, type Role } from "@/lib/rbac/permissions";
import { invitationEmail } from "@/lib/providers/email/templates";
import { sendEmailInBackground } from "@/lib/providers/email";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";
import { defaultAutomationsFor } from "@/lib/automation/defaults";
import { getPlanLimits } from "./billing.service";

export const DEFAULT_HOURS: BusinessHours = {
  mon: { open: "08:00", close: "17:00", closed: false },
  tue: { open: "08:00", close: "17:00", closed: false },
  wed: { open: "08:00", close: "17:00", closed: false },
  thu: { open: "08:00", close: "17:00", closed: false },
  fri: { open: "08:00", close: "17:00", closed: false },
  sat: { open: "09:00", close: "13:00", closed: true },
  sun: { open: "09:00", close: "13:00", closed: true },
};

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export interface CreateOrganizationInput {
  name: string;
  industry: (typeof schema.industry.enumValues)[number];
  timezone?: string;
  forwardingPhone?: string;
  website?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}

/** Creates an organization, its OWNER membership, default AI config, default automations and a trial subscription. */
export async function createOrganization(
  userId: string,
  input: CreateOrganizationInput,
  meta: { sessionId?: string; ip: string | null; userAgent: string | null; isDemo?: boolean },
) {
  const db = await getDb();
  const base = slugify(input.name) || "business";
  let slug = base;
  for (let i = 0; i < 5; i++) {
    const taken = await db.query.organizations.findFirst({ where: eq(schema.organizations.slug, slug), columns: { id: true } });
    if (!taken) break;
    slug = `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4)}`;
  }

  const org = await db.transaction(async (tx) => {
    const [org] = await tx
      .insert(schema.organizations)
      .values({
        name: input.name.trim(),
        slug,
        industry: input.industry,
        timezone: input.timezone ?? "America/New_York",
        forwardingPhone: input.forwardingPhone,
        website: input.website,
        city: input.city,
        state: input.state,
        postalCode: input.postalCode,
        businessHours: DEFAULT_HOURS,
        isDemo: meta.isDemo ?? false,
      })
      .returning();
    await tx.insert(schema.memberships).values({ organizationId: org.id, userId, role: "OWNER" });
    await tx.insert(schema.aiConfigurations).values({ organizationId: org.id });
    await tx.insert(schema.subscriptions).values({
      organizationId: org.id,
      planCode: "BUSINESS",
      status: "TRIALING",
      trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86400000),
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + TRIAL_DAYS * 86400000),
    });
    const defaults = defaultAutomationsFor(org.name);
    if (defaults.length) await tx.insert(schema.automations).values(defaults.map((a) => ({ ...a, organizationId: org.id, isSystem: true })));
    await tx.update(schema.users).set({ defaultOrganizationId: org.id }).where(and(eq(schema.users.id, userId), isNull(schema.users.defaultOrganizationId)));
    return org;
  });

  if (meta.sessionId) await switchActiveOrganization(meta.sessionId, org.id);
  await audit({ organizationId: org.id, userId, ipAddress: meta.ip, userAgentHash: fingerprint(meta.userAgent), actorLabel: "Owner" }, "org.created", { resourceType: "organization", resourceId: org.id });
  return org;
}

export async function getOrganization(ctx: TenantContext) {
  const db = await getDb();
  const org = await db.query.organizations.findFirst({ where: and(eq(schema.organizations.id, ctx.organizationId), isNull(schema.organizations.deletedAt)) });
  if (!org) throw notFound("Organization not found");
  return org;
}

export interface UpdateOrganizationInput {
  name?: string;
  industry?: (typeof schema.industry.enumValues)[number];
  website?: string | null;
  email?: string | null;
  forwardingPhone?: string | null;
  timezone?: string;
  addressLine1?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  serviceArea?: { radiusMiles?: number; zipCodes?: string[]; cities?: string[] } | null;
  businessHours?: BusinessHours;
  emergencyAvailable?: boolean;
  onboardingStep?: number;
  onboardingCompleted?: boolean;
  dataRetentionDays?: number;
}

export async function updateOrganization(ctx: TenantContext, input: UpdateOrganizationInput) {
  requirePermission(ctx, "settings:manage");
  const db = await getDb();
  const { onboardingCompleted, ...rest } = input;
  const [org] = await db
    .update(schema.organizations)
    .set({ ...rest, ...(onboardingCompleted ? { onboardingCompletedAt: new Date() } : {}), updatedAt: new Date() })
    .where(and(eq(schema.organizations.id, ctx.organizationId), isNull(schema.organizations.deletedAt)))
    .returning();
  if (!org) throw notFound();
  await audit(ctx, "org.updated", { resourceType: "organization", resourceId: org.id, metadata: { fields: Object.keys(input) } });
  if (input.dataRetentionDays !== undefined) await audit(ctx, "privacy.retention_updated", { metadata: { days: input.dataRetentionDays } });
  return org;
}

/** Allows partial onboarding updates without settings:manage (the owner creating the org always has it anyway). */
export async function advanceOnboarding(ctx: TenantContext, step: number, completed = false) {
  const db = await getDb();
  await db
    .update(schema.organizations)
    .set({ onboardingStep: step, ...(completed ? { onboardingCompletedAt: new Date() } : {}), updatedAt: new Date() })
    .where(eq(schema.organizations.id, ctx.organizationId));
}

export async function listUserOrganizations(userId: string) {
  const db = await getDb();
  const rows = await db
    .select({ id: schema.organizations.id, name: schema.organizations.name, slug: schema.organizations.slug, role: schema.memberships.role, isDemo: schema.organizations.isDemo })
    .from(schema.memberships)
    .innerJoin(schema.organizations, eq(schema.memberships.organizationId, schema.organizations.id))
    .where(and(eq(schema.memberships.userId, userId), isNull(schema.organizations.deletedAt)))
    .orderBy(asc(schema.organizations.createdAt));
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Team
// ---------------------------------------------------------------------------------------------

export async function listMembers(ctx: TenantContext) {
  requirePermission(ctx, "team:read");
  const db = await getDb();
  return db
    .select({
      membershipId: schema.memberships.id,
      userId: schema.users.id,
      firstName: schema.users.firstName,
      lastName: schema.users.lastName,
      email: schema.users.email,
      phone: schema.users.phone,
      role: schema.memberships.role,
      title: schema.memberships.title,
      notifySms: schema.memberships.notifySms,
      notifyEmail: schema.memberships.notifyEmail,
      lastLoginAt: schema.users.lastLoginAt,
      createdAt: schema.memberships.createdAt,
    })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.memberships.userId, schema.users.id))
    .where(and(eq(schema.memberships.organizationId, ctx.organizationId), isNull(schema.users.deletedAt)))
    .orderBy(asc(schema.memberships.createdAt));
}

export async function listInvitations(ctx: TenantContext) {
  requirePermission(ctx, "team:read");
  const db = await getDb();
  return db.query.invitations.findMany({
    where: and(eq(schema.invitations.organizationId, ctx.organizationId), isNull(schema.invitations.acceptedAt), gt(schema.invitations.expiresAt, new Date())),
    columns: { id: true, email: true, role: true, createdAt: true, expiresAt: true },
    orderBy: [asc(schema.invitations.createdAt)],
  });
}

export async function inviteMember(ctx: TenantContext, input: { email: string; role: Role }) {
  requirePermission(ctx, "team:manage");
  if (!canAssignRole(ctx.role, input.role)) throw forbidden("You cannot assign that role.");
  const db = await getDb();
  const email = input.email.trim().toLowerCase();

  const limits = await getPlanLimits(ctx.organizationId);
  const [{ members }] = await db.select({ members: count() }).from(schema.memberships).where(eq(schema.memberships.organizationId, ctx.organizationId));
  if (members >= limits.teamMembers) throw planLimit(`Your plan allows ${limits.teamMembers} team members. Upgrade to add more.`);

  const existingUser = await db.query.users.findFirst({ where: eq(schema.users.email, email), columns: { id: true } });
  if (existingUser) {
    const m = await db.query.memberships.findFirst({ where: and(eq(schema.memberships.userId, existingUser.id), eq(schema.memberships.organizationId, ctx.organizationId)) });
    if (m) throw conflict("That person is already on your team.");
  }

  const raw = randomToken(32);
  const org = await getOrganization(ctx);
  await db.delete(schema.invitations).where(and(eq(schema.invitations.organizationId, ctx.organizationId), eq(schema.invitations.email, email), isNull(schema.invitations.acceptedAt)));
  const [inv] = await db
    .insert(schema.invitations)
    .values({ organizationId: ctx.organizationId, email, role: input.role, invitedByUserId: ctx.userId, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + 7 * 86400000) })
    .returning({ id: schema.invitations.id, email: schema.invitations.email, role: schema.invitations.role, expiresAt: schema.invitations.expiresAt });
  sendEmailInBackground(invitationEmail(email, ctx.actorLabel, org.name, `${env().APP_URL}/invite?token=${raw}`));
  await audit(ctx, "team.invited", { resourceType: "invitation", resourceId: inv.id, metadata: { role: input.role } });
  return inv;
}

export async function revokeInvitation(ctx: TenantContext, invitationId: string) {
  requirePermission(ctx, "team:manage");
  const db = await getDb();
  const res = await db.delete(schema.invitations).where(and(eq(schema.invitations.id, invitationId), eq(schema.invitations.organizationId, ctx.organizationId))).returning({ id: schema.invitations.id });
  if (!res.length) throw notFound();
}

export async function previewInvitation(rawToken: string) {
  const db = await getDb();
  const inv = await db.query.invitations.findFirst({ where: and(eq(schema.invitations.tokenHash, sha256(rawToken)), isNull(schema.invitations.acceptedAt), gt(schema.invitations.expiresAt, new Date())) });
  if (!inv) return null;
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, inv.organizationId), columns: { name: true } });
  return { email: inv.email, role: inv.role, organizationName: org?.name ?? "" };
}

/** Accept an invitation as the currently signed-in user. The email must match. */
export async function acceptInvitation(userId: string, userEmail: string, rawToken: string, meta: { sessionId?: string; ip: string | null; userAgent: string | null }) {
  const db = await getDb();
  const inv = await db.query.invitations.findFirst({ where: and(eq(schema.invitations.tokenHash, sha256(rawToken)), isNull(schema.invitations.acceptedAt), gt(schema.invitations.expiresAt, new Date())) });
  if (!inv) throw badRequest("This invitation is invalid or has expired.");
  if (inv.email !== userEmail.toLowerCase()) throw forbidden("This invitation was sent to a different email address.");
  await db.transaction(async (tx) => {
    await tx.insert(schema.memberships).values({ organizationId: inv.organizationId, userId, role: inv.role }).onConflictDoNothing();
    await tx.update(schema.invitations).set({ acceptedAt: new Date() }).where(eq(schema.invitations.id, inv.id));
    await tx.update(schema.users).set({ defaultOrganizationId: inv.organizationId }).where(and(eq(schema.users.id, userId), isNull(schema.users.defaultOrganizationId)));
  });
  if (meta.sessionId) await switchActiveOrganization(meta.sessionId, inv.organizationId);
  await audit({ organizationId: inv.organizationId, userId, ipAddress: meta.ip, userAgentHash: fingerprint(meta.userAgent), actorLabel: userEmail }, "team.joined", { resourceType: "membership", metadata: { role: inv.role } });
  return { organizationId: inv.organizationId };
}

export async function changeMemberRole(ctx: TenantContext, targetUserId: string, role: Role) {
  requirePermission(ctx, "team:manage");
  if (!canAssignRole(ctx.role, role)) throw forbidden("You cannot assign that role.");
  const db = await getDb();
  const target = await db.query.memberships.findFirst({ where: and(eq(schema.memberships.userId, targetUserId), eq(schema.memberships.organizationId, ctx.organizationId)) });
  if (!target) throw notFound("Team member not found");
  if (target.role === "OWNER" && ctx.role !== "OWNER") throw forbidden("Only an owner can change another owner.");
  if (target.role === "OWNER" && role !== "OWNER") await assertNotLastOwner(db, ctx.organizationId);
  await db.update(schema.memberships).set({ role, updatedAt: new Date() }).where(eq(schema.memberships.id, target.id));
  await audit(ctx, "team.role_changed", { resourceType: "membership", resourceId: target.id, metadata: { from: target.role, to: role, targetUserId } });
}

export async function updateMemberNotifications(ctx: TenantContext, targetUserId: string, input: { notifySms?: boolean; notifyEmail?: boolean; title?: string | null }) {
  if (targetUserId !== ctx.userId) requirePermission(ctx, "team:manage");
  const db = await getDb();
  const res = await db
    .update(schema.memberships)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(schema.memberships.userId, targetUserId), eq(schema.memberships.organizationId, ctx.organizationId)))
    .returning({ id: schema.memberships.id });
  if (!res.length) throw notFound();
}

export async function removeMember(ctx: TenantContext, targetUserId: string) {
  requirePermission(ctx, "team:manage");
  const db = await getDb();
  const target = await db.query.memberships.findFirst({ where: and(eq(schema.memberships.userId, targetUserId), eq(schema.memberships.organizationId, ctx.organizationId)) });
  if (!target) throw notFound("Team member not found");
  if (target.role === "OWNER") {
    if (ctx.role !== "OWNER") throw forbidden("Only an owner can remove another owner.");
    await assertNotLastOwner(db, ctx.organizationId);
  }
  await db.transaction(async (tx) => {
    await tx.delete(schema.memberships).where(eq(schema.memberships.id, target.id));
    await tx.update(schema.sessions).set({ activeOrganizationId: null }).where(and(eq(schema.sessions.userId, targetUserId), eq(schema.sessions.activeOrganizationId, ctx.organizationId)));
    await tx.update(schema.leads).set({ assignedToUserId: null }).where(and(eq(schema.leads.organizationId, ctx.organizationId), eq(schema.leads.assignedToUserId, targetUserId)));
  });
  await audit(ctx, "team.removed", { resourceType: "membership", resourceId: target.id, metadata: { targetUserId } });
}

async function assertNotLastOwner(db: DbOrTx, organizationId: string) {
  const [{ owners }] = await db.select({ owners: count() }).from(schema.memberships).where(and(eq(schema.memberships.organizationId, organizationId), eq(schema.memberships.role, "OWNER")));
  if (owners <= 1) throw badRequest("An organization must keep at least one owner.");
}

/** Request account deletion: soft-delete now, purge job after 30 days (see worker/jobs/privacy). */
export async function requestOrganizationDeletion(ctx: TenantContext) {
  requirePermission(ctx, "account:delete");
  const db = await getDb();
  const now = new Date();
  await db.update(schema.organizations).set({ deletionRequestedAt: now, deletedAt: now, updatedAt: now }).where(eq(schema.organizations.id, ctx.organizationId));
  await db.update(schema.sessions).set({ activeOrganizationId: null }).where(eq(schema.sessions.activeOrganizationId, ctx.organizationId));
  await audit(ctx, "org.deletion_requested", { resourceType: "organization", resourceId: ctx.organizationId });
}

export function planCatalog() {
  return PLAN_CATALOG;
}
