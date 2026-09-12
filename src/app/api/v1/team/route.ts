import { withApi } from "@/lib/api/handler";
import { inviteSchema } from "@/lib/api/schemas";
import { inviteMember, listInvitations, listMembers } from "@/services/organization.service";

export const GET = withApi({ permission: "team:read" }, async ({ tenant }) => {
  const ctx = tenant();
  const [members, invitations] = await Promise.all([listMembers(ctx), listInvitations(ctx)]);
  return { members, invitations };
});

export const POST = withApi({ permission: "team:manage", body: inviteSchema }, async ({ tenant, body }) => inviteMember(tenant(), body));
