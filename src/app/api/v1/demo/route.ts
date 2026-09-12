import { z } from "zod";
import { clientIp, withApi } from "@/lib/api/handler";
import { createDemoWorkspace } from "@/lib/demo/seed";
import { DEMO_SCENARIOS, startDemoScenario } from "@/lib/demo/simulator";

/** POST {} → create/switch to the demo workspace. POST { scenario } → run a scenario in it. GET → scenario list. */
export const GET = withApi({ auth: "none" }, async () => Object.entries(DEMO_SCENARIOS).map(([key, s]) => ({ key, label: s.label, steps: s.steps.length })));

export const POST = withApi({ requireOrg: false, body: z.object({ scenario: z.string().max(40).optional() }) }, async ({ req, body, session, ctx }) => {
  if (body.scenario) {
    if (!ctx) throw new Error("No active organization");
    return startDemoScenario(ctx, body.scenario);
  }
  return createDemoWorkspace(session!.user.id, { sessionId: session!.session.id, ip: clientIp(req), userAgent: req.headers.get("user-agent") });
});
