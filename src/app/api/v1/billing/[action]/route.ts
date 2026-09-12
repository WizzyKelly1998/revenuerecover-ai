import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withApi, type RouteParams } from "@/lib/api/handler";
import { checkoutSchema } from "@/lib/api/schemas";
import { getBillingOverview, openPortal, setCancelAtPeriodEnd, startCheckout } from "@/services/billing.service";

/**
 * GET  /api/v1/billing/overview
 * POST /api/v1/billing/checkout { plan, interval } → { url }
 * POST /api/v1/billing/portal → { url }
 * POST /api/v1/billing/cancel { cancel: boolean }
 */
const handlers: Record<string, (req: NextRequest, ctx: RouteParams) => Promise<Response>> = {
  overview: withApi({ permission: "billing:read" }, async ({ tenant }) => getBillingOverview(tenant())),
  checkout: withApi({ permission: "billing:manage", body: checkoutSchema }, async ({ tenant, body, session }) => startCheckout(tenant(), body, session!.user.email)),
  portal: withApi({ permission: "billing:manage" }, async ({ tenant }) => openPortal(tenant())),
  cancel: withApi({ permission: "billing:manage", body: z.object({ cancel: z.boolean() }) }, async ({ tenant, body }) => {
    await setCancelAtPeriodEnd(tenant(), body.cancel);
    return { ok: true };
  }),
};

async function dispatch(req: NextRequest, ctx: RouteParams) {
  const { action } = await ctx.params;
  const h = handlers[action];
  if (!h) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown billing action" } }, { status: 404 });
  return h(req, ctx);
}
export const GET = dispatch;
export const POST = dispatch;
