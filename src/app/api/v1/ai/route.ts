import { withApi } from "@/lib/api/handler";
import { aiConfigSchema } from "@/lib/api/schemas";
import { getAiConfig, updateAiConfig } from "@/services/settings.service";

export const GET = withApi({ permission: "ai:read" }, async ({ tenant }) => getAiConfig(tenant()));
export const PATCH = withApi({ permission: "ai:manage", body: aiConfigSchema }, async ({ tenant, body }) => updateAiConfig(tenant(), body));
