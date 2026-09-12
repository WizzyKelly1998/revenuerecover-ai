import { withApi } from "@/lib/api/handler";
import { noteSchema, updateLeadSchema } from "@/lib/api/schemas";
import { addNote, deleteLead, getLead, updateLead } from "@/services/lead.service";
import { emitWebhookEvent } from "@/services/integration.service";

export const GET = withApi({ auth: "session-or-apikey", permission: "leads:read" }, async ({ tenant, params }) => getLead(tenant(), params.id));

export const PATCH = withApi({ auth: "session-or-apikey", permission: "leads:write", body: updateLeadSchema }, async ({ tenant, params, body }) => {
  const ctx = tenant();
  const lead = await updateLead(ctx, params.id, body);
  if (body.status) await emitWebhookEvent(ctx.organizationId, "lead.status_changed", { leadId: lead.id, status: lead.status }, `lead.status:${lead.id}:${lead.status}:${lead.updatedAt.getTime()}`);
  return lead;
});

/** POST adds a note to the timeline. */
export const POST = withApi({ permission: "leads:write", body: noteSchema }, async ({ tenant, params, body }) => addNote(tenant(), params.id, body.note));

export const DELETE = withApi({ permission: "leads:delete" }, async ({ tenant, params }) => {
  await deleteLead(tenant(), params.id);
  return { ok: true };
});
