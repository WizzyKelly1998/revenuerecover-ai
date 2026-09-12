import { z } from "zod";
import { withApi } from "@/lib/api/handler";
import { automationSchema } from "@/lib/api/schemas";
import { createAutomation, listAutomations, listExecutions, restoreDefaultAutomations } from "@/services/settings.service";

const query = z.object({ include: z.enum(["executions"]).optional(), automationId: z.string().uuid().optional() });

export const GET = withApi({ permission: "automations:read", query }, async ({ tenant, query }) => {
  const ctx = tenant();
  const automations = await listAutomations(ctx);
  if (query.include === "executions") return { automations, executions: await listExecutions(ctx, query.automationId) };
  return { automations };
});

export const POST = withApi({ permission: "automations:manage", body: automationSchema.or(z.object({ restoreDefaults: z.literal(true) })) }, async ({ tenant, body }) => {
  if ("restoreDefaults" in body) return { restored: await restoreDefaultAutomations(tenant()) };
  return createAutomation(tenant(), body);
});
