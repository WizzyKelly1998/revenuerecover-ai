import { withApi } from "@/lib/api/handler";
import { createEstimateSchema, estimateStatusSchema, pageQuery } from "@/lib/api/schemas";
import { createEstimate, listEstimates } from "@/services/estimate.service";

export const GET = withApi({ auth: "session-or-apikey", permission: "estimates:read", query: pageQuery.extend({ status: estimateStatusSchema.optional() }) }, async ({ tenant, query }) => listEstimates(tenant(), query));

export const POST = withApi({ auth: "session-or-apikey", permission: "estimates:write", body: createEstimateSchema }, async ({ tenant, body }) => createEstimate(tenant(), body));
