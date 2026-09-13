import { requireAdminPage } from "@/lib/auth/admin-session";
import { AdminSimpleList } from "@/components/admin/views";

export default async function Page() {
  await requireAdminPage();
  return <AdminSimpleList title="AI usage (30 days)" description="Token consumption and handoffs by business." path="/api/admin/ai-usage" columns={[{ key: "name", label: "Business" }, { key: "runs", label: "Runs" }, { key: "tokens", label: "Tokens" }, { key: "handoffs", label: "Handoffs" }]} />;
}
