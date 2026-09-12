export const ROLES = ["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "leads:read",
  "leads:write",
  "leads:delete",
  "conversations:read",
  "conversations:write",
  "conversations:takeover",
  "appointments:read",
  "appointments:write",
  "estimates:read",
  "estimates:write",
  "analytics:read",
  "automations:read",
  "automations:manage",
  "ai:read",
  "ai:manage",
  "knowledge:read",
  "knowledge:manage",
  "team:read",
  "team:manage",
  "billing:read",
  "billing:manage",
  "integrations:read",
  "integrations:manage",
  "settings:read",
  "settings:manage",
  "exports:run",
  "account:delete",
  "apikeys:manage",
  "audit:read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const EMPLOYEE: Permission[] = [
  "leads:read",
  "leads:write",
  "conversations:read",
  "conversations:write",
  "conversations:takeover",
  "appointments:read",
  "appointments:write",
  "estimates:read",
  "estimates:write",
  "knowledge:read",
  "ai:read",
  "team:read",
  "settings:read",
];

const MANAGER: Permission[] = [
  ...EMPLOYEE,
  "leads:delete",
  "analytics:read",
  "automations:read",
  "automations:manage",
  "knowledge:manage",
  "ai:manage",
  "exports:run",
  "integrations:read",
];

const ADMIN: Permission[] = [...MANAGER, "team:manage", "integrations:manage", "settings:manage", "billing:read", "apikeys:manage", "audit:read"];

const OWNER: Permission[] = [...ADMIN, "billing:manage", "account:delete"];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  OWNER: new Set(OWNER),
  ADMIN: new Set(ADMIN),
  MANAGER: new Set(MANAGER),
  EMPLOYEE: new Set(EMPLOYEE),
};

export function permissionsForRole(role: Role): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function roleHas(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/** Who may assign which roles. OWNER can assign anything; ADMIN can assign up to ADMIN. */
export function canAssignRole(actor: Role, target: Role): boolean {
  if (actor === "OWNER") return true;
  if (actor === "ADMIN") return target !== "OWNER";
  return false;
}
