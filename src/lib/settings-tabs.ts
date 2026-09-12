import type { Permission } from "@/lib/rbac/permissions";

/** Settings navigation (plain module so server pages can import it). */
export const SETTINGS_TABS: Array<{ slug: string; label: string; group: string; permission?: Permission }> = [
  { slug: "profile", label: "Profile", group: "You" },
  { slug: "security", label: "Security", group: "You" },
  { slug: "notifications", label: "Notifications", group: "You" },
  { slug: "business", label: "Business", group: "Business", permission: "settings:read" },
  { slug: "team", label: "Team & roles", group: "Business", permission: "team:read" },
  { slug: "phone", label: "Phone & SMS", group: "Business", permission: "integrations:read" },
  { slug: "ai", label: "Assistant", group: "Assistant", permission: "ai:read" },
  { slug: "knowledge", label: "Knowledge", group: "Assistant", permission: "knowledge:read" },
  { slug: "automations", label: "Automations", group: "Assistant", permission: "automations:read" },
  { slug: "billing", label: "Billing", group: "Account", permission: "billing:read" },
  { slug: "integrations", label: "Integrations & API", group: "Account", permission: "integrations:read" },
  { slug: "privacy", label: "Privacy & data", group: "Account", permission: "settings:read" },
  { slug: "audit", label: "Audit log", group: "Account", permission: "audit:read" },
];
