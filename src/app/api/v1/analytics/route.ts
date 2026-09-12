import { withApi } from "@/lib/api/handler";
import { rangeQuery } from "@/lib/api/schemas";
import { getAnalytics, getDashboard, resolveRange } from "@/services/analytics.service";

/** GET /api/v1/analytics?range=7d[&view=dashboard] */
export const GET = withApi({ permission: "analytics:read", query: rangeQuery }, async ({ tenant, query, req }) => {
  const range = resolveRange(query.range, { from: query.from, to: query.to, tzOffsetMinutes: query.tz });
  return req.nextUrl.searchParams.get("view") === "dashboard" ? getDashboard(tenant(), range) : getAnalytics(tenant(), range);
});
