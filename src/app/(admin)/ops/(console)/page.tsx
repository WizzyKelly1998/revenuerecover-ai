import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminOverview } from "@/components/admin/views";

export default async function OpsHome() {
  await requireAdminPage();
  return <AdminOverview />;
}
