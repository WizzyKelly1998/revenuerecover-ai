import { withApi } from "@/lib/api/handler";
import { getConversation, markRead } from "@/services/conversation.service";

export const GET = withApi({ permission: "conversations:read" }, async ({ tenant, params, req }) => {
  const ctx = tenant();
  const data = await getConversation(ctx, params.id);
  if (req.nextUrl.searchParams.get("markRead") === "1") await markRead(ctx, params.id);
  return data;
});
