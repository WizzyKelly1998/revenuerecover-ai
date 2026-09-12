import { z } from "zod";
import { withApi } from "@/lib/api/handler";
import { memberUpdateSchema } from "@/lib/api/schemas";
import { changeMemberRole, removeMember, revokeInvitation, updateMemberNotifications } from "@/services/organization.service";

/** [id] is a user id for members, or an invitation id when ?kind=invitation. */
const kindQuery = z.object({ kind: z.enum(["member", "invitation"]).default("member") });

export const PATCH = withApi({ permission: "team:read", body: memberUpdateSchema }, async ({ tenant, params, body }) => {
  const ctx = tenant();
  const { role, ...prefs } = body;
  if (role) await changeMemberRole(ctx, params.id, role);
  if (Object.keys(prefs).length) await updateMemberNotifications(ctx, params.id, prefs);
  return { ok: true };
});

export const DELETE = withApi({ permission: "team:manage", query: kindQuery }, async ({ tenant, params, query }) => {
  if (query.kind === "invitation") await revokeInvitation(tenant(), params.id);
  else await removeMember(tenant(), params.id);
  return { ok: true };
});
