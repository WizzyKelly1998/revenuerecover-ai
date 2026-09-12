import { z } from "zod";
import { clientIp, withApi } from "@/lib/api/handler";
import { notFound } from "@/lib/errors";
import { acceptInvitation, previewInvitation } from "@/services/organization.service";

const tokenQuery = z.object({ token: z.string().min(20) });

/** GET ?token= → preview (public). POST { token } → accept as the signed-in user. */
export const GET = withApi({ auth: "none", query: tokenQuery }, async ({ query }) => {
  const inv = await previewInvitation(query.token);
  if (!inv) throw notFound("This invitation is invalid or has expired.");
  return inv;
});

export const POST = withApi({ requireOrg: false, body: tokenQuery }, async ({ req, body, session }) =>
  acceptInvitation(session!.user.id, session!.user.email, body.token, { sessionId: session!.session.id, ip: clientIp(req), userAgent: req.headers.get("user-agent") }),
);
