import { requireAppSession } from "@/lib/auth/page-session";
import { CreateBusiness } from "@/components/app/create-business";
import { env } from "@/lib/env";

export const metadata = { title: "Create your business" };

export default async function CreateBusinessPage() {
  const s = await requireAppSession({ requireOrg: false });
  return <CreateBusiness demoEnabled={env().DEMO_ENABLED} hasOrganizations={s.organizations.length > 0} />;
}
