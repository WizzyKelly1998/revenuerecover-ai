import { withApi } from "@/lib/api/handler";
import { automationSchema } from "@/lib/api/schemas";
import { deleteAutomation, updateAutomation } from "@/services/settings.service";

export const PATCH = withApi({ permission: "automations:manage", body: automationSchema.partial() }, async ({ tenant, params, body }) => updateAutomation(tenant(), params.id, body));
export const DELETE = withApi({ permission: "automations:manage" }, async ({ tenant, params }) => {
  await deleteAutomation(tenant(), params.id);
  return { ok: true };
});
