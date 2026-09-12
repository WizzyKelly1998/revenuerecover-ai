import { NextResponse, type NextRequest } from "next/server";
import { withApi, type RouteParams } from "@/lib/api/handler";
import { apiKeySchema, connectNumberSchema, createWebhookSchema } from "@/lib/api/schemas";
import { connectPhoneNumber, createOutboundWebhook, issueApiKey, listProviderNumbers } from "@/services/integration.service";

/**
 * GET  /api/v1/integrations/phone-numbers  → numbers available in the provider account
 * POST /api/v1/integrations/phone-numbers  → connect one to this business
 * POST /api/v1/integrations/webhooks       → create outbound webhook (secret returned once)
 * POST /api/v1/integrations/api-keys       → issue API key (plaintext returned once)
 */
const get: Record<string, (req: NextRequest, ctx: RouteParams) => Promise<Response>> = {
  "phone-numbers": withApi({ permission: "integrations:manage" }, async ({ tenant }) => listProviderNumbers(tenant())),
};
const post: Record<string, (req: NextRequest, ctx: RouteParams) => Promise<Response>> = {
  "phone-numbers": withApi({ permission: "integrations:manage", body: connectNumberSchema }, async ({ tenant, body }) => connectPhoneNumber(tenant(), body)),
  webhooks: withApi({ permission: "integrations:manage", body: createWebhookSchema }, async ({ tenant, body }) => createOutboundWebhook(tenant(), body)),
  "api-keys": withApi({ permission: "apikeys:manage", body: apiKeySchema }, async ({ tenant, body }) => issueApiKey(tenant(), body.name)),
};

export async function GET(req: NextRequest, ctx: RouteParams) {
  const { resource } = await ctx.params;
  const h = get[resource];
  return h ? h(req, ctx) : NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown resource" } }, { status: 404 });
}
export async function POST(req: NextRequest, ctx: RouteParams) {
  const { resource } = await ctx.params;
  const h = post[resource];
  return h ? h(req, ctx) : NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown resource" } }, { status: 404 });
}
