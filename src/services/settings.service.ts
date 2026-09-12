import { and, asc, count, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AutomationAction, AutomationConditions } from "@/db/schema/automation";
import type { BookingRules, EscalationRules } from "@/db/schema/ai";
import { audit } from "@/lib/audit";
import { defaultAutomationsFor } from "@/lib/automation/defaults";
import { badRequest, notFound, planLimit } from "@/lib/errors";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";
import { getPlanLimits } from "./billing.service";

// ---------------------------------------------------------------------------------------------
// AI configuration
// ---------------------------------------------------------------------------------------------

export async function getAiConfig(ctx: TenantContext) {
  requirePermission(ctx, "ai:read");
  const db = await getDb();
  const row = await db.query.aiConfigurations.findFirst({ where: eq(schema.aiConfigurations.organizationId, ctx.organizationId) });
  if (!row) {
    const [created] = await db.insert(schema.aiConfigurations).values({ organizationId: ctx.organizationId }).returning();
    return created;
  }
  return row;
}

export interface AiConfigInput {
  enabled?: boolean;
  agentName?: string;
  tone?: (typeof schema.aiTone.enumValues)[number];
  greetingTemplate?: string;
  pricingGuidance?: string | null;
  prohibitedClaims?: string[];
  escalationRules?: EscalationRules;
  bookingRules?: BookingRules;
  qualificationQuestions?: string[];
  maxAiTurns?: number;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  respectQuietHours?: boolean;
  allowedUrls?: string[];
}

export async function updateAiConfig(ctx: TenantContext, input: AiConfigInput) {
  requirePermission(ctx, "ai:manage");
  const db = await getDb();
  if (input.maxAiTurns !== undefined && (input.maxAiTurns < 1 || input.maxAiTurns > 100)) throw badRequest("Max turns must be between 1 and 100");
  for (const u of input.allowedUrls ?? []) {
    try {
      const parsed = new URL(u.startsWith("http") ? u : `https://${u}`);
      if (parsed.protocol !== "https:") throw new Error();
    } catch {
      throw badRequest(`Allowed links must be https URLs: ${u}`);
    }
  }
  await getAiConfig(ctx);
  const [row] = await db.update(schema.aiConfigurations).set({ ...input, updatedAt: new Date() }).where(eq(schema.aiConfigurations.organizationId, ctx.organizationId)).returning();
  await audit(ctx, "ai.config_updated", { metadata: { fields: Object.keys(input) } });
  return row;
}

// ---------------------------------------------------------------------------------------------
// Automations
// ---------------------------------------------------------------------------------------------

export async function listAutomations(ctx: TenantContext) {
  requirePermission(ctx, "automations:read");
  const db = await getDb();
  const rows = await db.query.automations.findMany({ where: eq(schema.automations.organizationId, ctx.organizationId), orderBy: [asc(schema.automations.createdAt)] });
  return rows;
}

export async function listExecutions(ctx: TenantContext, automationId?: string, limit = 50) {
  requirePermission(ctx, "automations:read");
  const db = await getDb();
  return db.query.automationExecutions.findMany({
    where: and(eq(schema.automationExecutions.organizationId, ctx.organizationId), automationId ? eq(schema.automationExecutions.automationId, automationId) : undefined),
    orderBy: [desc(schema.automationExecutions.startedAt)],
    limit: Math.min(200, limit),
  });
}

export interface AutomationInput {
  name: string;
  description?: string | null;
  trigger: (typeof schema.automationTrigger.enumValues)[number];
  conditions?: AutomationConditions;
  actions: AutomationAction[];
  enabled?: boolean;
}

function validateActions(actions: AutomationAction[]) {
  if (!actions.length) throw badRequest("Add at least one action");
  if (actions.length > 10) throw badRequest("At most 10 actions per automation");
  for (const a of actions) {
    if (a.type === "SEND_SMS" && (!a.template?.trim() || a.template.length > 600)) throw badRequest("SMS templates must be 1–600 characters");
    if (a.type === "SCHEDULE_FOLLOWUP") {
      if (!a.days?.length || a.days.length > 8 || a.days.some((d) => d < 0 || d > 90)) throw badRequest("Follow-up days must be 1–8 values between 0 and 90");
      if (!a.template?.trim()) throw badRequest("Follow-up template is required");
    }
    if (a.type === "NOTIFY_USER" && !a.message?.trim()) throw badRequest("Notification message is required");
  }
}

export async function createAutomation(ctx: TenantContext, input: AutomationInput) {
  requirePermission(ctx, "automations:manage");
  validateActions(input.actions);
  const db = await getDb();
  const limits = await getPlanLimits(ctx.organizationId);
  const [{ n }] = await db.select({ n: count() }).from(schema.automations).where(eq(schema.automations.organizationId, ctx.organizationId));
  if (n >= limits.automations) throw planLimit(`Your plan allows ${limits.automations} automations.`);
  const [row] = await db.insert(schema.automations).values({ ...input, organizationId: ctx.organizationId, conditions: input.conditions ?? {}, enabled: input.enabled ?? true }).returning();
  await audit(ctx, "automation.updated", { resourceType: "automation", resourceId: row.id, metadata: { created: true } });
  return row;
}

export async function updateAutomation(ctx: TenantContext, id: string, input: Partial<AutomationInput>) {
  requirePermission(ctx, "automations:manage");
  if (input.actions) validateActions(input.actions);
  const db = await getDb();
  const [row] = await db.update(schema.automations).set({ ...input, updatedAt: new Date() }).where(and(eq(schema.automations.id, id), eq(schema.automations.organizationId, ctx.organizationId))).returning();
  if (!row) throw notFound("Automation not found");
  await audit(ctx, "automation.updated", { resourceType: "automation", resourceId: id, metadata: { fields: Object.keys(input) } });
  return row;
}

export async function deleteAutomation(ctx: TenantContext, id: string) {
  requirePermission(ctx, "automations:manage");
  const db = await getDb();
  const rows = await db.delete(schema.automations).where(and(eq(schema.automations.id, id), eq(schema.automations.organizationId, ctx.organizationId))).returning({ id: schema.automations.id });
  if (!rows.length) throw notFound("Automation not found");
  await audit(ctx, "automation.updated", { resourceType: "automation", resourceId: id, metadata: { deleted: true } });
}

export async function restoreDefaultAutomations(ctx: TenantContext) {
  requirePermission(ctx, "automations:manage");
  const db = await getDb();
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, ctx.organizationId), columns: { name: true } });
  const existing = await db.query.automations.findMany({ where: eq(schema.automations.organizationId, ctx.organizationId), columns: { name: true } });
  const names = new Set(existing.map((e) => e.name));
  const missing = defaultAutomationsFor(org?.name ?? "").filter((d) => !names.has(d.name));
  if (missing.length) await db.insert(schema.automations).values(missing.map((m) => ({ ...m, organizationId: ctx.organizationId, isSystem: true })));
  return missing.length;
}

// ---------------------------------------------------------------------------------------------
// Audit log (customer-visible)
// ---------------------------------------------------------------------------------------------

export async function listAuditLogs(ctx: TenantContext, limit = 100) {
  requirePermission(ctx, "audit:read");
  const db = await getDb();
  return db.query.auditLogs.findMany({ where: eq(schema.auditLogs.organizationId, ctx.organizationId), orderBy: [desc(schema.auditLogs.createdAt)], limit: Math.min(500, limit) });
}

export async function listUserSessions(userId: string) {
  const db = await getDb();
  return db.query.sessions.findMany({
    where: and(eq(schema.sessions.userId, userId)),
    columns: { id: true, ipAddress: true, userAgentHash: true, createdAt: true, lastSeenAt: true, expiresAt: true, revokedAt: true, mfaVerifiedAt: true },
    orderBy: [desc(schema.sessions.lastSeenAt)],
    limit: 20,
  });
}
