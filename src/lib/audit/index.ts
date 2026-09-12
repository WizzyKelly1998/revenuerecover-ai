import { getDb, schema, type DbOrTx } from "@/db/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { SYSTEM_USER_ID } from "@/lib/tenancy/context";
import { logger } from "@/lib/observability/logger";

export type AuditAction =
  | "auth.signup"
  | "auth.oauth_linked"
  | "auth.login"
  | "auth.login_failed"
  | "auth.logout"
  | "auth.logout_all"
  | "auth.password_changed"
  | "auth.password_reset_requested"
  | "auth.password_reset"
  | "auth.email_verified"
  | "auth.mfa_enabled"
  | "auth.mfa_disabled"
  | "auth.suspicious_login"
  | "org.created"
  | "org.updated"
  | "org.deletion_requested"
  | "team.invited"
  | "team.joined"
  | "team.role_changed"
  | "team.removed"
  | "billing.checkout_started"
  | "billing.subscription_changed"
  | "billing.portal_opened"
  | "integration.created"
  | "integration.updated"
  | "integration.deleted"
  | "apikey.created"
  | "apikey.revoked"
  | "export.requested"
  | "ai.config_updated"
  | "automation.updated"
  | "phone.updated"
  | "privacy.retention_updated"
  | "conversation.takeover"
  | "conversation.ai_resumed";

export async function audit(
  ctx: Pick<TenantContext, "organizationId" | "userId" | "ipAddress" | "userAgentHash" | "actorLabel"> | null,
  action: AuditAction,
  opts: { resourceType?: string; resourceId?: string; result?: "success" | "failure"; metadata?: Record<string, unknown>; db?: DbOrTx } = {},
): Promise<void> {
  try {
    const db = opts.db ?? (await getDb());
    await db.insert(schema.auditLogs).values({
      organizationId: ctx?.organizationId ?? null,
      actorUserId: ctx && ctx.userId !== SYSTEM_USER_ID ? ctx.userId : null,
      actorLabel: ctx?.actorLabel ?? "System",
      action,
      resourceType: opts.resourceType,
      resourceId: opts.resourceId,
      ipAddress: ctx?.ipAddress ?? null,
      userAgentHash: ctx?.userAgentHash ?? null,
      result: opts.result ?? "success",
      metadata: opts.metadata,
    });
  } catch (err) {
    logger.error({ err, action }, "audit write failed");
  }
}
