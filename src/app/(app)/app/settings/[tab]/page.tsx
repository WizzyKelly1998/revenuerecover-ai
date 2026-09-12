import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { requireAppSession } from "@/lib/auth/page-session";
import { SettingsLayout } from "@/components/app/settings/layout";
import { SETTINGS_TABS } from "@/lib/settings-tabs";
import { NotificationSettings, ProfileSettings, SecuritySettings } from "@/components/app/settings/account";
import { BusinessSettings } from "@/components/app/settings/business";
import { TeamSettings } from "@/components/app/settings/team";
import { PhoneSettings } from "@/components/app/settings/phone";
import { AiSandbox, AiSettings } from "@/components/app/settings/ai";
import { KnowledgeSettings } from "@/components/app/settings/knowledge";
import { BillingSettings } from "@/components/app/settings/billing";
import { IntegrationsSettings } from "@/components/app/settings/integrations";
import { AuditSettings, PrivacySettings } from "@/components/app/settings/privacy";

export async function generateMetadata({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  const t = SETTINGS_TABS.find((x) => x.slug === tab);
  return { title: t ? `${t.label} settings` : "Settings" };
}

export default async function SettingsTabPage({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  const s = await requireAppSession();
  const def = SETTINGS_TABS.find((x) => x.slug === tab);
  if (!def) notFound();
  if (def.permission && !s.permissions.includes(def.permission)) redirect("/app/settings/profile");
  if (tab === "automations") redirect("/app/automations");
  const has = (p: string) => s.permissions.includes(p as never);
  const org = s.organization!;

  let content: React.ReactNode;
  switch (tab) {
    case "profile": content = <ProfileSettings />; break;
    case "security": content = <SecuritySettings />; break;
    case "notifications": content = <NotificationSettings />; break;
    case "business": content = <BusinessSettings canManage={has("settings:manage")} />; break;
    case "team": content = <TeamSettings canManage={has("team:manage")} myUserId={s.user.id} myRole={s.role ?? "EMPLOYEE"} />; break;
    case "phone": content = <PhoneSettings canManage={has("integrations:manage")} />; break;
    case "ai": content = <div className="grid gap-4 xl:grid-cols-[1fr_380px] xl:items-start"><div className="space-y-4"><AiSettings canManage={has("ai:manage")} /></div><div className="xl:sticky xl:top-[72px]"><AiSandbox compact /></div></div>; break;
    case "knowledge": content = <KnowledgeSettings canManage={has("knowledge:manage")} />; break;
    case "billing": content = <Suspense><BillingSettings canManage={has("billing:manage")} isDemo={org.isDemo} /></Suspense>; break;
    case "integrations": content = <IntegrationsSettings canManage={has("integrations:manage")} canKeys={has("apikeys:manage")} />; break;
    case "privacy": content = <PrivacySettings canManage={has("settings:manage")} canDelete={has("account:delete")} canExport={has("exports:run")} />; break;
    case "audit": content = <AuditSettings />; break;
    default: notFound();
  }
  return <SettingsLayout permissions={s.permissions}>{content}</SettingsLayout>;
}
