import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminWebhooks } from "@/components/admin/views";

export default async function Page() {
  await requireAdminPage();
  return <AdminWebhooks />;
}
