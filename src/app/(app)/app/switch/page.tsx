import { requireAppSession } from "@/lib/auth/page-session";
import { SwitchOrganization } from "@/components/app/switch-org";

export const metadata = { title: "Choose a business" };

export default async function SwitchPage() {
  const s = await requireAppSession({ requireOrg: false });
  return <SwitchOrganization organizations={s.organizations} />;
}
