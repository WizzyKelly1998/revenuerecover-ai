import { NextResponse, type NextRequest } from "next/server";
import { withApi, type RouteParams } from "@/lib/api/handler";
import { updateNumberSchema, updateWebhookSchema } from "@/lib/api/schemas";
import { deleteIntegration, releasePhoneNumber, revokeApiKey, updateIntegration, updatePhoneNumber } from "@/services/integration.service";

const patch: Record<string, (req: NextRequest, ctx: RouteParams) => Promise<Response>> = {
  "phone-numbers": withApi({ permission: "integrations:manage", body: updateNumberSchema }, async ({ tenant, params, body }) => updatePhoneNumber(tenant(), params.id, body)),
  webhooks: withApi({ permission: "integrations:manage", body: updateWebhookSchema }, async ({ tenant, params, body }) => updateIntegration(tenant(), params.id, body)),
};
const del: Record<string, (req: NextRequest, ctx: RouteParams) => Promise<Response>> = {
  "phone-numbers": withApi({ permission: "integrations:manage" }, async ({ tenant, params }) => {
    await releasePhoneNumber(tenant(), params.id);
    return { ok: true };
  }),
  webhooks: withApi({ permission: "integrations:manage" }, async ({ tenant, params }) => {
    await deleteIntegration(tenant(), params.id);
    return { ok: true };
  }),
  "api-keys": withApi({ permission: "apikeys:manage" }, async ({ tenant, params }) => {
    await revokeApiKey(tenant(), params.id);
    return { ok: true };
  }),
};

export async function PATCH(req: NextRequest, ctx: RouteParams) {
  const { resource } = await ctx.params;
  const h = patch[resource];
  return h ? h(req, ctx) : NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown resource" } }, { status: 404 });
}
export async function DELETE(req: NextRequest, ctx: RouteParams) {
  const { resource } = await ctx.params;
  const h = del[resource];
  return h ? h(req, ctx) : NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown resource" } }, { status: 404 });
}
