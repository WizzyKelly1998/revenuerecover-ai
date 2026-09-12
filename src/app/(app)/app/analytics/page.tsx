import { requireAppSession } from "@/lib/auth/page-session";
import { AnalyticsView } from "@/components/app/analytics";
import { redirect } from "next/navigation";

export const metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  const s = await requireAppSession();
  if (!s.permissions.includes("analytics:read")) redirect("/app");
  return <AnalyticsView canExport={s.permissions.includes("exports:run")} />;
}
