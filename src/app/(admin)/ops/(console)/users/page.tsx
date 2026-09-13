import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminUsers } from "@/components/admin/views";

export default async function Page() {
  const admin = await requireAdminPage();
  return <AdminUsers isOwner={admin.role === "SUPER_ADMIN"} />;
}
