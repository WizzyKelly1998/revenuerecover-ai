import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminFlags } from "@/components/admin/views";

export default async function Page() {
  await requireAdminPage();
  return <AdminFlags />;
}
