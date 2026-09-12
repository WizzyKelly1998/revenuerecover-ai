import { NextResponse, type NextRequest } from "next/server";
import { withApi, type RouteParams } from "@/lib/api/handler";
import { assignSchema, noteSchema, resolveSchema, sendMessageSchema } from "@/lib/api/schemas";
import { badRequest } from "@/lib/errors";
import * as convos from "@/services/conversation.service";
import { emitWebhookEvent } from "@/services/integration.service";

/**
 * POST /api/v1/conversations/:id/messages | takeover | resume | pause | assign | resolve | read | notes
 */
const handlers: Record<string, (req: NextRequest, ctx: RouteParams) => Promise<Response>> = {
  messages: withApi({ permission: "conversations:write", body: sendMessageSchema }, async ({ tenant, params, body }) => {
    const ctx = tenant();
    // A human reply implicitly takes over from the assistant so the AI does not talk over them.
    const { conversation } = await convos.getConversation(ctx, params.id);
    if (conversation.handler === "AI") await convos.takeover(ctx, params.id, { assignToSelf: true });
    const res = await convos.sendMessage(ctx, { conversationId: params.id, body: body.body, sender: "USER" });
    if ("skipped" in res) throw badRequest(res.skipped === "opted_out" ? "This customer has opted out of text messages." : res.skipped === "no_number" ? "Connect a business phone number before sending messages." : "Duplicate message.");
    if ("deferredUntil" in res) throw badRequest("Message deferred by quiet hours.");
    return res.message;
  }),
  takeover: withApi({ permission: "conversations:takeover" }, async ({ tenant, params }) => convos.takeover(tenant(), params.id, { assignToSelf: true })),
  resume: withApi({ permission: "conversations:takeover" }, async ({ tenant, params }) => convos.resumeAi(tenant(), params.id)),
  pause: withApi({ permission: "conversations:takeover" }, async ({ tenant, params }) => convos.pauseAi(tenant(), params.id)),
  assign: withApi({ permission: "conversations:write", body: assignSchema }, async ({ tenant, params, body }) => convos.assignConversation(tenant(), params.id, body.userId)),
  resolve: withApi({ permission: "conversations:write", body: resolveSchema }, async ({ tenant, params, body }) => convos.resolveConversation(tenant(), params.id, body.resolved)),
  read: withApi({ permission: "conversations:read" }, async ({ tenant, params }) => {
    await convos.markRead(tenant(), params.id);
    return { ok: true };
  }),
  notes: withApi({ permission: "conversations:write", body: noteSchema }, async ({ tenant, params, body }) => convos.addConversationNote(tenant(), params.id, body.note)),
  escalate: withApi({ permission: "conversations:write" }, async ({ tenant, params }) => {
    const ctx = tenant();
    const row = await convos.takeover(ctx, params.id, { assignToSelf: false });
    await emitWebhookEvent(ctx.organizationId, "conversation.needs_human", { conversationId: row.id, leadId: row.leadId }, `needs_human:${row.id}:${Date.now()}`);
    return row;
  }),
};

export async function POST(req: NextRequest, ctx: RouteParams) {
  const { action } = await ctx.params;
  const h = handlers[action];
  if (!h) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown action" } }, { status: 404 });
  return h(req, ctx);
}
