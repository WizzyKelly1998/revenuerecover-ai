import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminTeam } from "@/components/admin/team";

export default async function Page() {
  const admin = await requireAdminPage();
  if (admin.role !== "SUPER_ADMIN") redirect("/ops");
  return <AdminTeam me={{ id: admin.adminId, role: admin.role }} />;
}
