import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminSimpleList } from "@/components/admin/views";

export default async function Page() {
  await requireAdminPage();
  return <AdminSimpleList title="Admin audit log" description="Append-only record of every administrative action." path="/api/admin/audit" columns={[{ key: "createdAt", label: "When", render: (v) => new Date(String(v)).toLocaleString("en-US") }, { key: "adminEmail", label: "Admin" }, { key: "action", label: "Action" }, { key: "targetType", label: "Target" }, { key: "targetId", label: "Id" }, { key: "result", label: "Result" }]} />;
}
