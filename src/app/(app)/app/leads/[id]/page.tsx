import { requireAppSession } from "@/lib/auth/page-session";
import { LeadDetailView } from "@/components/app/lead-detail";

export const metadata = { title: "Lead" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireAppSession();
  return <LeadDetailView id={id} canWrite={s.permissions.includes("leads:write")} canDelete={s.permissions.includes("leads:delete")} />;
}
