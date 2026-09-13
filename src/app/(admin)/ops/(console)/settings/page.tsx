import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminSettings } from "@/components/admin/views";

export default async function Page() {
  await requireAdminPage();
  return <AdminSettings />;
}
