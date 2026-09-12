import { Suspense } from "react";
import { requireAppSession } from "@/lib/auth/page-session";
import { LeadsView } from "@/components/app/leads";

export const metadata = { title: "Leads" };

export default async function LeadsPage() {
  const s = await requireAppSession();
  return (
    <Suspense>
      <LeadsView canWrite={s.permissions.includes("leads:write")} />
    </Suspense>
  );
}
