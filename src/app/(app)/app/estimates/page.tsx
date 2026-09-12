import { Suspense } from "react";
import { requireAppSession } from "@/lib/auth/page-session";
import { EstimatesView } from "@/components/app/estimates";

export const metadata = { title: "Estimates" };

export default async function EstimatesPage() {
  const s = await requireAppSession();
  return (
    <Suspense>
      <EstimatesView canWrite={s.permissions.includes("estimates:write")} />
    </Suspense>
  );
}
