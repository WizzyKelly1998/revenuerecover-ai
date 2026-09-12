import { withApi } from "@/lib/api/handler";
import { knowledgeEntrySchema } from "@/lib/api/schemas";
import { createKnowledgeEntry, listKnowledge } from "@/services/knowledge.service";

export const GET = withApi({ permission: "knowledge:read" }, async ({ tenant }) => listKnowledge(tenant()));
export const POST = withApi({ permission: "knowledge:manage", body: knowledgeEntrySchema }, async ({ tenant, body }) => createKnowledgeEntry(tenant(), body));
