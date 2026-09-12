import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminOrganizations } from "@/components/admin/views";

export default async function Page() {
  await requireAdminPage();
  return <AdminOrganizations />;
}
