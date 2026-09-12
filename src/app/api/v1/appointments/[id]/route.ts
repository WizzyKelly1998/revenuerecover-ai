import { withApi } from "@/lib/api/handler";
import { updateAppointmentSchema } from "@/lib/api/schemas";
import { updateAppointment } from "@/services/appointment.service";
import { emitWebhookEvent } from "@/services/integration.service";

export const PATCH = withApi({ auth: "session-or-apikey", permission: "appointments:write", body: updateAppointmentSchema }, async ({ tenant, params, body }) => {
  const ctx = tenant();
  const appt = await updateAppointment(ctx, params.id, body);
  if (body.status === "CONFIRMED") await emitWebhookEvent(ctx.organizationId, "appointment.confirmed", { appointmentId: appt.id, leadId: appt.leadId, startsAt: appt.startsAt }, `appt:${appt.id}:CONFIRMED`);
  return appt;
});
