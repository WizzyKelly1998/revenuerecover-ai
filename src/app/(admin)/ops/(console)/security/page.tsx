import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminSimpleList } from "@/components/admin/views";

export default async function Page() {
  await requireAdminPage();
  return <AdminSimpleList title="Security events" description="Lockouts, forged webhooks, prompt-injection attempts and new-device sign-ins." path="/api/admin/security" columns={[{ key: "createdAt", label: "When", format: "datetime" }, { key: "severity", label: "Severity", format: "severity" }, { key: "type", label: "Type" }, { key: "ipAddress", label: "IP" }, { key: "details", label: "Details", format: "json" }]} />;
}
