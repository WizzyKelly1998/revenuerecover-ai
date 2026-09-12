import { withApi } from "@/lib/api/handler";
import { createLeadSchema, leadListQuery } from "@/lib/api/schemas";
import { fireTrigger } from "@/lib/automation/engine";
import { createLead, listAssignees, listLeads } from "@/services/lead.service";
import { emitWebhookEvent } from "@/services/integration.service";

/**
 * GET  /api/v1/leads — list/search (session or API key)
 * POST /api/v1/leads — create; also the public intake endpoint for API keys (source defaults to API)
 */
export const GET = withApi({ auth: "session-or-apikey", permission: "leads:read", query: leadListQuery }, async ({ tenant, query, req }) => {
  const ctx = tenant();
  const result = await listLeads(ctx, query);
  if (req.nextUrl.searchParams.get("include") === "assignees") return { ...result, assignees: await listAssignees(ctx) };
  return result;
});

export const POST = withApi({ auth: "session-or-apikey", permission: "leads:write", body: createLeadSchema }, async ({ tenant, body, session }) => {
  const ctx = tenant();
  const source = body.source ?? (session ? "MANUAL" : "API");
  const { lead, contact } = await createLead(ctx, { ...body, source, consentSource: body.consentSource ?? (session ? "manual_entry" : "api") });
  await fireTrigger(ctx, "NEW_LEAD", { key: `new_lead:${lead.id}`, leadId: lead.id, contactId: contact.id });
  await emitWebhookEvent(ctx.organizationId, "lead.created", { leadId: lead.id, status: lead.status, source: lead.source, phone: contact.phoneE164, firstName: contact.firstName, lastName: contact.lastName, serviceRequested: lead.serviceRequested }, `lead.created:${lead.id}`);
  return { lead, contact };
});
