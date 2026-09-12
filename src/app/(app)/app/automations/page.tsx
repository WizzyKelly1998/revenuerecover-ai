import { requireAppSession } from "@/lib/auth/page-session";
import { AutomationsView } from "@/components/app/automations";
import { redirect } from "next/navigation";

export const metadata = { title: "Automations" };

export default async function AutomationsPage() {
  const s = await requireAppSession();
  if (!s.permissions.includes("automations:read")) redirect("/app");
  return <AutomationsView canManage={s.permissions.includes("automations:manage")} />;
}
