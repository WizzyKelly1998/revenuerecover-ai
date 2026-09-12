import { requireAppSession } from "@/lib/auth/page-session";
import { DashboardView } from "@/components/app/dashboard";

export default async function DashboardPage() {
  const s = await requireAppSession();
  return <DashboardView firstName={s.user.firstName} isDemo={s.organization!.isDemo} onboardingCompleted={s.organization!.onboardingCompleted} />;
}
