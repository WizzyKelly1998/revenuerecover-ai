import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminUsers } from "@/components/admin/views";

export default async function Page() {
  await requireAdminPage();
  return <AdminUsers />;
}
