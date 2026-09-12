import { withApi } from "@/lib/api/handler";
import { estimateStatusUpdateSchema } from "@/lib/api/schemas";
import { getEstimate, sendEstimate, updateEstimateStatus } from "@/services/estimate.service";
import { emitWebhookEvent } from "@/services/integration.service";

export const GET = withApi({ auth: "session-or-apikey", permission: "estimates:read" }, async ({ tenant, params }) => getEstimate(tenant(), params.id));

/** PATCH { status } — accept / decline / viewed / expired. */
export const PATCH = withApi({ auth: "session-or-apikey", permission: "estimates:write", body: estimateStatusUpdateSchema }, async ({ tenant, params, body }) => {
  const ctx = tenant();
  const est = await updateEstimateStatus(ctx, params.id, body.status, body.reason);
  if (body.status === "ACCEPTED") await emitWebhookEvent(ctx.organizationId, "estimate.accepted", { estimateId: est.id, leadId: est.leadId, amountCents: est.amountCents }, `estimate.accepted:${est.id}`);
  return est;
});

/** POST sends a draft estimate (text summary + follow-up sequence). */
export const POST = withApi({ auth: "session-or-apikey", permission: "estimates:write" }, async ({ tenant, params, req }) => {
  const sendSms = req.nextUrl.searchParams.get("sms") !== "0";
  return sendEstimate(tenant(), params.id, { sendSmsSummary: sendSms });
});
