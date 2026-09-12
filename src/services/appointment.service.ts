import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { getDb, schema, type DbOrTx } from "@/db/client";
import { fireTrigger } from "@/lib/automation/engine";
import { badRequest, notFound } from "@/lib/errors";
import { getCalendarProvider } from "@/lib/providers/calendar";
import { requirePermission, systemContext, type TenantContext } from "@/lib/tenancy/context";
import { addActivity, setLeadStatus } from "./lead.service";
import { notifyOrganization } from "./notification.service";

export type AppointmentStatus = (typeof schema.appointmentStatus.enumValues)[number];

export interface CreateAppointmentInput {
  contactId: string;
  leadId?: string | null;
  title: string;
  serviceType?: string;
  startsAt: Date;
  endsAt?: Date;
  location?: string;
  notes?: string;
  assignedToUserId?: string | null;
  /** Users confirm immediately; the AI creates PENDING_CONFIRMATION (see BookingRules). */
  status?: "PENDING_CONFIRMATION" | "CONFIRMED" | "PROPOSED";
  createdBy?: "USER" | "AI" | "API";
}

export async function createAppointment(ctx: TenantContext, input: CreateAppointmentInput, db?: DbOrTx) {
  requirePermission(ctx, "appointments:write");
  const d = db ?? (await getDb());
  const contact = await d.query.contacts.findFirst({ where: and(eq(schema.contacts.id, input.contactId), eq(schema.contacts.organizationId, ctx.organizationId)) });
  if (!contact) throw notFound("Contact not found");
  if (input.leadId) {
    const lead = await d.query.leads.findFirst({ where: and(eq(schema.leads.id, input.leadId), eq(schema.leads.organizationId, ctx.organizationId)), columns: { id: true } });
    if (!lead) throw notFound("Lead not found");
  }
  const endsAt = input.endsAt ?? new Date(input.startsAt.getTime() + 2 * 3_600_000);
  if (endsAt <= input.startsAt) throw badRequest("End time must be after start time");
  if (input.assignedToUserId) {
    const m = await d.query.memberships.findFirst({ where: and(eq(schema.memberships.organizationId, ctx.organizationId), eq(schema.memberships.userId, input.assignedToUserId)), columns: { id: true } });
    if (!m) throw badRequest("Assignee is not a member of this organization");
  }

  const status = input.status ?? "CONFIRMED";
  const [appt] = await d
    .insert(schema.appointments)
    .values({
      organizationId: ctx.organizationId,
      contactId: contact.id,
      leadId: input.leadId ?? null,
      title: input.title.trim(),
      serviceType: input.serviceType,
      startsAt: input.startsAt,
      endsAt,
      location: input.location ?? ([contact.addressLine1, contact.city].filter(Boolean).join(", ") || null),
      notes: input.notes,
      assignedToUserId: input.assignedToUserId ?? null,
      status,
      createdBy: input.createdBy ?? "USER",
      confirmedAt: status === "CONFIRMED" ? new Date() : null,
    })
    .returning();

  if (status === "CONFIRMED") await confirmWithCalendar(d, ctx, appt);

  if (input.leadId) {
    await addActivity(d, ctx, input.leadId, "APPOINTMENT", `Appointment ${status === "CONFIRMED" ? "confirmed" : "requested"}: ${appt.title} on ${appt.startsAt.toISOString()}`, { appointmentId: appt.id });
    if (status === "CONFIRMED") await setLeadStatus(d, ctx, input.leadId, "APPOINTMENT_BOOKED", { onlyFrom: ["NEW", "CONTACTED", "QUALIFIED"] });
  }
  if (status === "CONFIRMED") await fireTrigger(ctx, "APPOINTMENT_CREATED", { key: `appointment_created:${appt.id}`, leadId: input.leadId ?? null, appointmentId: appt.id, contactId: contact.id });
  else if (status === "PENDING_CONFIRMATION") {
    await notifyOrganization(ctx.organizationId, {
      type: "APPOINTMENT",
      title: "Appointment request needs confirmation",
      body: `${[contact.firstName, contact.lastName].filter(Boolean).join(" ") || "A customer"} asked for ${appt.startsAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}.`,
      href: `/app/appointments?focus=${appt.id}`,
      roles: ["OWNER", "ADMIN", "MANAGER"],
      dedupeKey: `appt-request:${appt.id}`,
    });
  }
  return appt;
}

async function confirmWithCalendar(db: DbOrTx, ctx: TenantContext, appt: typeof schema.appointments.$inferSelect) {
  const calendar = getCalendarProvider();
  const res = await calendar.confirm({ organizationId: ctx.organizationId, appointmentId: appt.id, startsAt: appt.startsAt, endsAt: appt.endsAt, title: appt.title });
  await db.update(schema.appointments).set({ calendarProvider: calendar.name, calendarEventId: res.eventId, confirmedAt: new Date() }).where(eq(schema.appointments.id, appt.id));
}

export async function listAppointments(ctx: TenantContext, q: { from?: Date; to?: Date; status?: AppointmentStatus; assignedTo?: string; page?: number; pageSize?: number } = {}) {
  requirePermission(ctx, "appointments:read");
  const db = await getDb();
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(200, q.pageSize ?? 50);
  const where = and(
    eq(schema.appointments.organizationId, ctx.organizationId),
    q.from ? gte(schema.appointments.startsAt, q.from) : undefined,
    q.to ? lt(schema.appointments.startsAt, q.to) : undefined,
    q.status ? eq(schema.appointments.status, q.status) : undefined,
    q.assignedTo ? eq(schema.appointments.assignedToUserId, q.assignedTo) : undefined,
  );
  const [items, [{ total }]] = await Promise.all([
    db
      .select({
        id: schema.appointments.id,
        title: schema.appointments.title,
        serviceType: schema.appointments.serviceType,
        status: schema.appointments.status,
        startsAt: schema.appointments.startsAt,
        endsAt: schema.appointments.endsAt,
        location: schema.appointments.location,
        notes: schema.appointments.notes,
        leadId: schema.appointments.leadId,
        assignedToUserId: schema.appointments.assignedToUserId,
        createdBy: schema.appointments.createdBy,
        confirmedAt: schema.appointments.confirmedAt,
        contact: { id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, phoneE164: schema.contacts.phoneE164 },
      })
      .from(schema.appointments)
      .innerJoin(schema.contacts, eq(schema.appointments.contactId, schema.contacts.id))
      .where(where)
      .orderBy(asc(schema.appointments.startsAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: sql<number>`count(*)::int` }).from(schema.appointments).where(where),
  ]);
  return { items, page, pageSize, total };
}

export interface UpdateAppointmentInput {
  title?: string;
  serviceType?: string | null;
  startsAt?: Date;
  endsAt?: Date;
  location?: string | null;
  notes?: string | null;
  assignedToUserId?: string | null;
  status?: AppointmentStatus;
  cancellationReason?: string;
}

export async function updateAppointment(ctx: TenantContext, appointmentId: string, input: UpdateAppointmentInput) {
  requirePermission(ctx, "appointments:write");
  const db = await getDb();
  const appt = await db.query.appointments.findFirst({ where: and(eq(schema.appointments.id, appointmentId), eq(schema.appointments.organizationId, ctx.organizationId)) });
  if (!appt) throw notFound("Appointment not found");
  const now = new Date();
  const patch: Partial<typeof schema.appointments.$inferInsert> = { ...input, updatedAt: now };
  delete (patch as Record<string, unknown>).cancellationReason;

  const rescheduling = input.startsAt && input.startsAt.getTime() !== appt.startsAt.getTime();
  if (rescheduling && !input.endsAt) patch.endsAt = new Date(input.startsAt!.getTime() + (appt.endsAt.getTime() - appt.startsAt.getTime()));
  if ((patch.endsAt ?? appt.endsAt) <= (patch.startsAt ?? appt.startsAt)) throw badRequest("End time must be after start time");

  if (input.status === "CANCELLED") {
    patch.cancelledAt = now;
    patch.cancellationReason = input.cancellationReason ?? null;
    if (appt.calendarEventId) await getCalendarProvider().cancel({ organizationId: ctx.organizationId, eventId: appt.calendarEventId });
  }
  if (input.status === "CONFIRMED" && appt.status !== "CONFIRMED") patch.confirmedAt = now;
  if (rescheduling && appt.status === "CONFIRMED") patch.status = input.status ?? "CONFIRMED";

  const [updated] = await db.update(schema.appointments).set(patch).where(eq(schema.appointments.id, appt.id)).returning();

  if (input.status === "CONFIRMED" && appt.status !== "CONFIRMED") {
    await confirmWithCalendar(db, ctx, updated);
    if (updated.leadId) {
      await addActivity(db, ctx, updated.leadId, "APPOINTMENT", `Appointment confirmed: ${updated.title}`, { appointmentId: updated.id });
      await setLeadStatus(db, ctx, updated.leadId, "APPOINTMENT_BOOKED", { onlyFrom: ["NEW", "CONTACTED", "QUALIFIED"] });
    }
    await fireTrigger(ctx, "APPOINTMENT_CREATED", { key: `appointment_created:${updated.id}`, leadId: updated.leadId, appointmentId: updated.id, contactId: updated.contactId });
  } else if (updated.leadId && (input.status || rescheduling)) {
    await addActivity(db, ctx, updated.leadId, "APPOINTMENT", rescheduling ? `Appointment rescheduled to ${updated.startsAt.toISOString()}` : `Appointment ${input.status?.toLowerCase().replace("_", " ")}`, { appointmentId: updated.id });
  }
  if (input.status === "COMPLETED" && updated.leadId) {
    await setLeadStatus(db, ctx, updated.leadId, "WON", { onlyFrom: ["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT"], extra: { recoveredValueCents: sql`coalesce(${schema.leads.recoveredValueCents}, ${schema.leads.estimatedValueCents})` } });
  }
  return updated;
}

/** Scheduler: mark past confirmed appointments as NO_SHOW candidates after a grace period and fire APPOINTMENT_MISSED. */
export async function detectMissedAppointments(graceMinutes = 120): Promise<number> {
  const db = await getDb();
  const cutoff = new Date(Date.now() - graceMinutes * 60_000);
  const rows = await db
    .update(schema.appointments)
    .set({ status: "NO_SHOW", updatedAt: new Date() })
    .where(and(eq(schema.appointments.status, "CONFIRMED"), lte(schema.appointments.endsAt, cutoff)))
    .returning();
  for (const a of rows) {
    const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, a.organizationId), columns: { isDemo: true } });
    const ctx = systemContext(a.organizationId, org?.isDemo ?? false, `no-show:${a.id}`);
    await fireTrigger(ctx, "APPOINTMENT_MISSED", { key: `appointment_missed:${a.id}`, leadId: a.leadId, appointmentId: a.id, contactId: a.contactId });
  }
  return rows.length;
}

/** Scheduler: send reminders ~24h before confirmed appointments (through the SMS automation path). */
export async function sendUpcomingReminders(): Promise<number> {
  const db = await getDb();
  const now = Date.now();
  const rows = await db.query.appointments.findMany({
    where: and(eq(schema.appointments.status, "CONFIRMED"), isNull(schema.appointments.reminderSentAt), gte(schema.appointments.startsAt, new Date(now)), lte(schema.appointments.startsAt, new Date(now + 24 * 3_600_000))),
    limit: 200,
  });
  let sent = 0;
  const convo = await import("./conversation.service");
  for (const a of rows) {
    const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, a.organizationId) });
    if (!org) continue;
    const ctx = systemContext(org.id, org.isDemo, `reminder:${a.id}`);
    const phone = await db.query.phoneNumbers.findFirst({ where: and(eq(schema.phoneNumbers.organizationId, org.id), eq(schema.phoneNumbers.status, "ACTIVE")) });
    const { conversation } = await convo.findOrCreateConversation(db, ctx, { contactId: a.contactId, leadId: a.leadId, phoneNumberId: phone?.id ?? null });
    const when = a.startsAt.toLocaleString("en-US", { timeZone: org.timezone, weekday: "long", hour: "numeric", minute: "2-digit" });
    const res = await convo.sendMessage(ctx, { conversationId: conversation.id, body: `Reminder from ${org.name}: your appointment is ${when}. Reply here if you need to change it.`, sender: "SYSTEM", sourceKey: `reminder:${a.id}`, automated: true });
    if ("message" in res || ("skipped" in res && res.skipped === "duplicate")) {
      await db.update(schema.appointments).set({ reminderSentAt: new Date() }).where(eq(schema.appointments.id, a.id));
      sent++;
    }
  }
  return sent;
}

export async function upcomingForDashboard(ctx: TenantContext, limit = 5) {
  const db = await getDb();
  return db
    .select({ id: schema.appointments.id, title: schema.appointments.title, startsAt: schema.appointments.startsAt, status: schema.appointments.status, contact: { firstName: schema.contacts.firstName, lastName: schema.contacts.lastName } })
    .from(schema.appointments)
    .innerJoin(schema.contacts, eq(schema.appointments.contactId, schema.contacts.id))
    .where(and(eq(schema.appointments.organizationId, ctx.organizationId), gte(schema.appointments.startsAt, new Date()), inArray(schema.appointments.status, ["CONFIRMED", "PENDING_CONFIRMATION"])))
    .orderBy(asc(schema.appointments.startsAt))
    .limit(limit);
}

export { desc };
