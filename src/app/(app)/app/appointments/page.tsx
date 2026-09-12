import { Suspense } from "react";
import { requireAppSession } from "@/lib/auth/page-session";
import { AppointmentsView } from "@/components/app/appointments";

export const metadata = { title: "Appointments" };

export default async function AppointmentsPage() {
  const s = await requireAppSession();
  return (
    <Suspense>
      <AppointmentsView canWrite={s.permissions.includes("appointments:write")} />
    </Suspense>
  );
}
