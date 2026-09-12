import { redirect } from "next/navigation";
import { requireAppSession } from "@/lib/auth/page-session";
import { OnboardingWizard } from "@/components/app/onboarding";

export const metadata = { title: "Setup" };

export default async function OnboardingPage() {
  const s = await requireAppSession();
  const org = s.organization!;
  if (org.isDemo) redirect("/app");
  if (!s.permissions.includes("settings:manage")) redirect("/app");
  return <OnboardingWizard initialStep={org.onboardingStep} orgName={org.name} firstName={s.user.firstName} />;
}
