import { withApi } from "@/lib/api/handler";
import { knowledgeEntrySchema } from "@/lib/api/schemas";
import { deleteKnowledgeEntry, updateKnowledgeEntry } from "@/services/knowledge.service";

export const PATCH = withApi({ permission: "knowledge:manage", body: knowledgeEntrySchema.partial() }, async ({ tenant, params, body }) => updateKnowledgeEntry(tenant(), params.id, body));
export const DELETE = withApi({ permission: "knowledge:manage" }, async ({ tenant, params }) => {
  await deleteKnowledgeEntry(tenant(), params.id);
  return { ok: true };
});
