import { redirect } from "next/navigation";
import { getSessionFromCookies } from "./session";
import { permissionsForRole, type Permission, type Role } from "@/lib/rbac/permissions";
import { listUserOrganizations } from "@/services/organization.service";

export interface AppSession {
  user: { id: string; email: string; firstName: string; lastName: string; emailVerified: boolean; mfaEnabled: boolean };
  organization: { id: string; name: string; slug: string; industry: string; isDemo: boolean; timezone: string; onboardingStep: number; onboardingCompleted: boolean } | null;
  role: Role | null;
  permissions: Permission[];
  organizations: Array<{ id: string; name: string; slug: string; role: Role; isDemo: boolean }>;
}

/** Server-component guard for /app pages. Redirects unauthenticated users; returns the session otherwise. */
export async function requireAppSession(opts: { requireOrg?: boolean; requireVerified?: boolean } = {}): Promise<AppSession> {
  const s = await getSessionFromCookies();
  if (!s) redirect("/login");
  const requireVerified = opts.requireVerified ?? true;
  if (requireVerified && !s.user.emailVerifiedAt) redirect("/verify-email");
  const organizations = await listUserOrganizations(s.user.id);
  const requireOrg = opts.requireOrg ?? true;
  if (requireOrg && !s.organization) redirect(organizations.length ? "/app/switch" : "/app/create-business");
  return {
    user: { id: s.user.id, email: s.user.email, firstName: s.user.firstName, lastName: s.user.lastName, emailVerified: Boolean(s.user.emailVerifiedAt), mfaEnabled: s.user.mfaEnabled },
    organization: s.organization
      ? { id: s.organization.id, name: s.organization.name, slug: s.organization.slug, industry: s.organization.industry, isDemo: s.organization.isDemo, timezone: s.organization.timezone, onboardingStep: s.organization.onboardingStep, onboardingCompleted: Boolean(s.organization.onboardingCompletedAt) }
      : null,
    role: s.role,
    permissions: s.role ? permissionsForRole(s.role) : [],
    organizations,
  };
}
