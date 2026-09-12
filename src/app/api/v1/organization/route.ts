import { withApi } from "@/lib/api/handler";
import { updateOrganizationSchema } from "@/lib/api/schemas";
import { getOrganization, requestOrganizationDeletion, updateOrganization } from "@/services/organization.service";

export const GET = withApi({ permission: "settings:read" }, async ({ tenant }) => getOrganization(tenant()));

export const PATCH = withApi({ permission: "settings:manage", body: updateOrganizationSchema }, async ({ tenant, body }) =>
  updateOrganization(tenant(), { ...body, website: body.website === "" ? null : body.website }),
);

export const DELETE = withApi({ permission: "account:delete" }, async ({ tenant }) => {
  await requestOrganizationDeletion(tenant());
  return { ok: true };
});
