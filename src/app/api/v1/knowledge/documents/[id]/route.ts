import { withApi } from "@/lib/api/handler";
import { deleteDocument } from "@/services/knowledge.service";

export const DELETE = withApi({ permission: "knowledge:manage" }, async ({ tenant, params }) => {
  await deleteDocument(tenant(), params.id);
  return { ok: true };
});
