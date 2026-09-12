import { withApi } from "@/lib/api/handler";
import { conversationListQuery } from "@/lib/api/schemas";
import { listConversations } from "@/services/conversation.service";

export const GET = withApi({ permission: "conversations:read", query: conversationListQuery }, async ({ tenant, query }) => listConversations(tenant(), query));
