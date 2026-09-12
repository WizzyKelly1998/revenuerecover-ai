import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminOrganizationDetail } from "@/components/admin/views";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const { id } = await params;
  return <AdminOrganizationDetail id={id} />;
}
