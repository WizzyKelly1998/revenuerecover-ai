import { forbidden } from "@/lib/errors";
import { type Permission, type Role, roleHas } from "@/lib/rbac/permissions";

/**
 * Everything a service needs to act on behalf of an authenticated user inside ONE organization.
 * Created exclusively by the API/page layer from a verified session — never from request input.
 */
export interface TenantContext {
  readonly organizationId: string;
  readonly userId: string;
  readonly role: Role;
  readonly requestId: string;
  readonly ipAddress: string | null;
  readonly userAgentHash: string | null;
  /** True when the org is a demo sandbox — providers must stay simulated. */
  readonly isDemo: boolean;
  readonly actorLabel: string;
}

export function can(ctx: TenantContext, permission: Permission): boolean {
  return roleHas(ctx.role, permission);
}

export function requirePermission(ctx: TenantContext, permission: Permission): void {
  if (!can(ctx, permission)) throw forbidden(`Missing permission: ${permission}`);
}

/** System context used by the worker when acting for an organization without a user. */
export function systemContext(organizationId: string, isDemo: boolean, requestId = "system"): TenantContext {
  return {
    organizationId,
    userId: "00000000-0000-0000-0000-000000000000",
    role: "OWNER",
    requestId,
    ipAddress: null,
    userAgentHash: null,
    isDemo,
    actorLabel: "System",
  };
}

export const SYSTEM_USER_ID = "00000000-0000-0000-0000-000000000000";
