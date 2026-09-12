import { withApi } from "@/lib/api/handler";
import { getIntegrationsOverview } from "@/services/integration.service";

export const GET = withApi({ permission: "integrations:read" }, async ({ tenant }) => getIntegrationsOverview(tenant()));
