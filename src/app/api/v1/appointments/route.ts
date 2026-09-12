import { withApi } from "@/lib/api/handler";
import { appointmentListQuery, createAppointmentSchema } from "@/lib/api/schemas";
import { createAppointment, listAppointments } from "@/services/appointment.service";
import { emitWebhookEvent } from "@/services/integration.service";

export const GET = withApi({ auth: "session-or-apikey", permission: "appointments:read", query: appointmentListQuery }, async ({ tenant, query }) => listAppointments(tenant(), query));

export const POST = withApi({ auth: "session-or-apikey", permission: "appointments:write", body: createAppointmentSchema }, async ({ tenant, body, session }) => {
  const ctx = tenant();
  const appt = await createAppointment(ctx, { ...body, createdBy: session ? "USER" : "API" });
  await emitWebhookEvent(ctx.organizationId, appt.status === "CONFIRMED" ? "appointment.confirmed" : "appointment.requested", { appointmentId: appt.id, leadId: appt.leadId, startsAt: appt.startsAt, status: appt.status }, `appt:${appt.id}:${appt.status}`);
  return appt;
});
