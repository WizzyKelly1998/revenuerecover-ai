import { withApi } from "@/lib/api/handler";
import { aiTestSchema } from "@/lib/api/schemas";
import { RULES } from "@/lib/rate-limit";
import { runSandboxTurn } from "@/services/ai-test.service";

/** POST { message, reset? } — run one sandbox turn against the real assistant configuration. */
export const POST = withApi({ permission: "ai:read", body: aiTestSchema, rateLimit: { rule: RULES.aiPerOrg, keyBy: "org", name: "ai-test" } }, async ({ tenant, body }) => runSandboxTurn(tenant(), body));
