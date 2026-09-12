import { clientIp, withApi } from "@/lib/api/handler";
import { createOrganizationSchema } from "@/lib/api/schemas";
import { createOrganization, listUserOrganizations } from "@/services/organization.service";

/** GET: organizations the user belongs to. POST: create a new business (becomes active). */
export const GET = withApi({ requireOrg: false }, async ({ session }) => listUserOrganizations(session!.user.id));

export const POST = withApi({ requireOrg: false, body: createOrganizationSchema }, async ({ req, body, session }) => {
  const org = await createOrganization(session!.user.id, { ...body, website: body.website || undefined }, { sessionId: session!.session.id, ip: clientIp(req), userAgent: req.headers.get("user-agent") });
  return { id: org.id, name: org.name, slug: org.slug };
});
