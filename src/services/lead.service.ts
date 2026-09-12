import { and, asc, desc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema, type DbOrTx } from "@/db/client";
import { badRequest, notFound } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { requirePermission, SYSTEM_USER_ID, type TenantContext } from "@/lib/tenancy/context";

export type LeadStatus = (typeof schema.leadStatus.enumValues)[number];
export type LeadSource = (typeof schema.leadSource.enumValues)[number];
export type LeadPriority = (typeof schema.leadPriority.enumValues)[number];

const ACTIVE_STATUSES: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT"];

// ---------------------------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------------------------

export async function upsertContact(
  db: DbOrTx,
  organizationId: string,
  input: { phone: string; firstName?: string | null; lastName?: string | null; email?: string | null; consentSource?: string },
) {
  const phone = normalizePhone(input.phone);
  if (!phone) throw badRequest("Invalid phone number");
  const existing = await db.query.contacts.findFirst({ where: and(eq(schema.contacts.organizationId, organizationId), eq(schema.contacts.phoneE164, phone)) });
  if (existing) {
    const patch: Partial<typeof schema.contacts.$inferInsert> = {};
    if (input.firstName && !existing.firstName) patch.firstName = input.firstName;
    if (input.lastName && !existing.lastName) patch.lastName = input.lastName;
    if (input.email && !existing.email) patch.email = input.email.toLowerCase();
    if (existing.deletedAt) patch.deletedAt = null;
    if (Object.keys(patch).length) {
      const [row] = await db.update(schema.contacts).set({ ...patch, updatedAt: new Date() }).where(eq(schema.contacts.id, existing.id)).returning();
      return row;
    }
    return existing;
  }
  const [row] = await db
    .insert(schema.contacts)
    .values({
      organizationId,
      phoneE164: phone,
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      email: input.email?.toLowerCase() ?? null,
      smsConsentAt: input.consentSource ? new Date() : null,
      smsConsentSource: input.consentSource ?? null,
    })
    .returning();
  return row;
}

// ---------------------------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------------------------

export interface LeadListQuery {
  status?: LeadStatus | "ACTIVE";
  search?: string;
  assignedTo?: string;
  source?: LeadSource;
  priority?: LeadPriority;
  sort?: "newest" | "oldest" | "value" | "followup";
  page?: number;
  pageSize?: number;
}

export async function listLeads(ctx: TenantContext, q: LeadListQuery) {
  requirePermission(ctx, "leads:read");
  const db = await getDb();
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, q.pageSize ?? 25));

  const where: SQL[] = [eq(schema.leads.organizationId, ctx.organizationId), isNull(schema.leads.deletedAt)];
  if (q.status === "ACTIVE") where.push(sql`${schema.leads.status} in ${ACTIVE_STATUSES}`);
  else if (q.status) where.push(eq(schema.leads.status, q.status));
  if (q.assignedTo) where.push(eq(schema.leads.assignedToUserId, q.assignedTo));
  if (q.source) where.push(eq(schema.leads.source, q.source));
  if (q.priority) where.push(eq(schema.leads.priority, q.priority));
  if (q.search) {
    const s = `%${q.search.trim()}%`;
    const digits = q.search.replace(/\D/g, "");
    const cond = or(
      ilike(schema.contacts.firstName, s),
      ilike(schema.contacts.lastName, s),
      ilike(schema.contacts.email, s),
      ilike(schema.leads.serviceRequested, s),
      ilike(schema.leads.location, s),
      digits.length >= 4 ? ilike(schema.contacts.phoneE164, `%${digits}%`) : sql`false`,
    );
    if (cond) where.push(cond);
  }

  const orderBy =
    q.sort === "oldest"
      ? asc(schema.leads.createdAt)
      : q.sort === "value"
        ? desc(sql`coalesce(${schema.leads.estimatedValueCents}, 0)`)
        : q.sort === "followup"
          ? asc(sql`coalesce(${schema.leads.nextFollowUpAt}, 'infinity'::timestamptz)`)
          : desc(schema.leads.createdAt);

  const base = db
    .select({
      id: schema.leads.id,
      status: schema.leads.status,
      priority: schema.leads.priority,
      source: schema.leads.source,
      serviceRequested: schema.leads.serviceRequested,
      location: schema.leads.location,
      estimatedValueCents: schema.leads.estimatedValueCents,
      recoveredValueCents: schema.leads.recoveredValueCents,
      isEmergency: schema.leads.isEmergency,
      assignedToUserId: schema.leads.assignedToUserId,
      lastContactAt: schema.leads.lastContactAt,
      nextFollowUpAt: schema.leads.nextFollowUpAt,
      createdAt: schema.leads.createdAt,
      contact: {
        id: schema.contacts.id,
        firstName: schema.contacts.firstName,
        lastName: schema.contacts.lastName,
        phoneE164: schema.contacts.phoneE164,
        email: schema.contacts.email,
        smsOptOutAt: schema.contacts.smsOptOutAt,
      },
    })
    .from(schema.leads)
    .innerJoin(schema.contacts, eq(schema.leads.contactId, schema.contacts.id))
    .where(and(...where));

  const [items, [{ total }]] = await Promise.all([
    base.orderBy(orderBy).limit(pageSize).offset((page - 1) * pageSize),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.leads)
      .innerJoin(schema.contacts, eq(schema.leads.contactId, schema.contacts.id))
      .where(and(...where)),
  ]);
  return { items, page, pageSize, total };
}

export async function getLead(ctx: TenantContext, leadId: string) {
  requirePermission(ctx, "leads:read");
  const db = await getDb();
  const lead = await db.query.leads.findFirst({ where: and(eq(schema.leads.id, leadId), eq(schema.leads.organizationId, ctx.organizationId), isNull(schema.leads.deletedAt)) });
  if (!lead) throw notFound("Lead not found");
  const [contact, activities, conversation, appointments, estimates, calls, tasks] = await Promise.all([
    db.query.contacts.findFirst({ where: eq(schema.contacts.id, lead.contactId) }),
    db.query.leadActivities.findMany({ where: eq(schema.leadActivities.leadId, lead.id), orderBy: [desc(schema.leadActivities.createdAt)], limit: 200 }),
    db.query.conversations.findFirst({ where: and(eq(schema.conversations.leadId, lead.id), eq(schema.conversations.organizationId, ctx.organizationId)), orderBy: [desc(schema.conversations.createdAt)] }),
    db.query.appointments.findMany({ where: and(eq(schema.appointments.leadId, lead.id), eq(schema.appointments.organizationId, ctx.organizationId)), orderBy: [desc(schema.appointments.startsAt)] }),
    db.query.estimates.findMany({ where: and(eq(schema.estimates.leadId, lead.id), eq(schema.estimates.organizationId, ctx.organizationId)), orderBy: [desc(schema.estimates.createdAt)] }),
    db.query.calls.findMany({ where: and(eq(schema.calls.leadId, lead.id), eq(schema.calls.organizationId, ctx.organizationId)), orderBy: [desc(schema.calls.startedAt)], limit: 50 }),
    db.query.tasks.findMany({ where: and(eq(schema.tasks.leadId, lead.id), eq(schema.tasks.organizationId, ctx.organizationId)), orderBy: [asc(schema.tasks.dueAt)] }),
  ]);
  return { lead, contact: contact!, activities, conversation: conversation ?? null, appointments, estimates, calls, tasks };
}

export interface CreateLeadInput {
  phone: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  source?: LeadSource;
  serviceRequested?: string;
  problemDescription?: string;
  location?: string;
  priority?: LeadPriority;
  estimatedValueCents?: number;
  assignedToUserId?: string;
  notes?: string;
  isEmergency?: boolean;
  consentSource?: string;
}

/** Create a lead (and contact). Used by the UI, the public API and the missed-call pipeline. */
export async function createLead(ctx: TenantContext, input: CreateLeadInput, db?: DbOrTx) {
  requirePermission(ctx, "leads:write");
  const d = db ?? (await getDb());
  const contact = await upsertContact(d, ctx.organizationId, input);
  const [lead] = await d
    .insert(schema.leads)
    .values({
      organizationId: ctx.organizationId,
      contactId: contact.id,
      source: input.source ?? "MANUAL",
      serviceRequested: input.serviceRequested,
      problemDescription: input.problemDescription,
      location: input.location,
      priority: input.priority ?? (input.isEmergency ? "URGENT" : "NORMAL"),
      estimatedValueCents: input.estimatedValueCents,
      assignedToUserId: input.assignedToUserId,
      notes: input.notes,
      isEmergency: input.isEmergency ?? false,
    })
    .returning();
  await addActivity(d, ctx, lead.id, "CREATED", `Lead created from ${(input.source ?? "MANUAL").toLowerCase().replace("_", " ")}`);
  return { lead, contact };
}

/** Find the most recent active lead for a contact or create one. Used by inbound calls/SMS. */
export async function findOrCreateActiveLead(db: DbOrTx, ctx: TenantContext, contactId: string, source: LeadSource) {
  const existing = await db.query.leads.findFirst({
    where: and(eq(schema.leads.organizationId, ctx.organizationId), eq(schema.leads.contactId, contactId), isNull(schema.leads.deletedAt), sql`${schema.leads.status} in ${ACTIVE_STATUSES}`),
    orderBy: [desc(schema.leads.createdAt)],
  });
  if (existing) return { lead: existing, created: false };
  const [lead] = await db.insert(schema.leads).values({ organizationId: ctx.organizationId, contactId, source }).returning();
  await addActivity(db, ctx, lead.id, "CREATED", `Lead created from ${source.toLowerCase().replace("_", " ")}`);
  return { lead, created: true };
}

export interface UpdateLeadInput {
  status?: LeadStatus;
  priority?: LeadPriority;
  serviceRequested?: string | null;
  problemDescription?: string | null;
  location?: string | null;
  assignedToUserId?: string | null;
  notes?: string | null;
  estimatedValueCents?: number | null;
  recoveredValueCents?: number | null;
  nextFollowUpAt?: Date | null;
  lostReason?: string | null;
  isEmergency?: boolean;
  details?: Record<string, string>;
  contact?: { firstName?: string | null; lastName?: string | null; email?: string | null; addressLine1?: string | null; city?: string | null; state?: string | null; postalCode?: string | null };
}

export async function updateLead(ctx: TenantContext, leadId: string, input: UpdateLeadInput, db?: DbOrTx) {
  requirePermission(ctx, "leads:write");
  const d = db ?? (await getDb());
  const lead = await d.query.leads.findFirst({ where: and(eq(schema.leads.id, leadId), eq(schema.leads.organizationId, ctx.organizationId), isNull(schema.leads.deletedAt)) });
  if (!lead) throw notFound("Lead not found");

  if (input.assignedToUserId) {
    const m = await d.query.memberships.findFirst({ where: and(eq(schema.memberships.organizationId, ctx.organizationId), eq(schema.memberships.userId, input.assignedToUserId)), columns: { id: true } });
    if (!m) throw badRequest("Assignee is not a member of this organization");
  }

  const { contact, details, ...rest } = input;
  const now = new Date();
  const patch: Partial<typeof schema.leads.$inferInsert> = { ...rest, updatedAt: now };
  if (details) patch.details = { ...lead.details, ...details };
  if (input.status && input.status !== lead.status) {
    if (input.status === "WON") {
      patch.wonAt = now;
      if (patch.recoveredValueCents == null && lead.recoveredValueCents == null) patch.recoveredValueCents = lead.estimatedValueCents ?? null;
    }
    if (input.status === "LOST") patch.lostAt = now;
    if (input.status === "DO_NOT_CONTACT") {
      await d.update(schema.contacts).set({ smsOptOutAt: now, updatedAt: now }).where(eq(schema.contacts.id, lead.contactId));
    }
  }

  const [updated] = await d.update(schema.leads).set(patch).where(eq(schema.leads.id, lead.id)).returning();
  if (contact) await d.update(schema.contacts).set({ ...contact, updatedAt: now }).where(eq(schema.contacts.id, lead.contactId));

  if (input.status && input.status !== lead.status) {
    await addActivity(d, ctx, lead.id, "STATUS_CHANGED", `Status changed from ${lead.status} to ${input.status}`, { from: lead.status, to: input.status });
  }
  if (input.assignedToUserId !== undefined && input.assignedToUserId !== lead.assignedToUserId) {
    await addActivity(d, ctx, lead.id, "ASSIGNED", input.assignedToUserId ? "Lead assigned" : "Lead unassigned", { userId: input.assignedToUserId });
  }
  return updated;
}

export async function addNote(ctx: TenantContext, leadId: string, note: string) {
  requirePermission(ctx, "leads:write");
  const db = await getDb();
  const lead = await db.query.leads.findFirst({ where: and(eq(schema.leads.id, leadId), eq(schema.leads.organizationId, ctx.organizationId), isNull(schema.leads.deletedAt)), columns: { id: true } });
  if (!lead) throw notFound("Lead not found");
  return addActivity(db, ctx, leadId, "NOTE", note.trim());
}

export async function deleteLead(ctx: TenantContext, leadId: string) {
  requirePermission(ctx, "leads:delete");
  const db = await getDb();
  const res = await db
    .update(schema.leads)
    .set({ deletedAt: new Date() })
    .where(and(eq(schema.leads.id, leadId), eq(schema.leads.organizationId, ctx.organizationId), isNull(schema.leads.deletedAt)))
    .returning({ id: schema.leads.id });
  if (!res.length) throw notFound("Lead not found");
}

export async function addActivity(
  db: DbOrTx,
  ctx: Pick<TenantContext, "organizationId" | "userId" | "actorLabel">,
  leadId: string,
  type: (typeof schema.leadActivityType.enumValues)[number],
  summary: string,
  metadata?: Record<string, unknown>,
) {
  const [row] = await db
    .insert(schema.leadActivities)
    .values({
      organizationId: ctx.organizationId,
      leadId,
      type,
      actorUserId: ctx.userId === SYSTEM_USER_ID ? null : ctx.userId,
      actorLabel: ctx.actorLabel,
      summary,
      metadata,
    })
    .returning();
  return row;
}

/**
 * Transition a lead to a new status from system code paths (appointments, estimates, AI tools),
 * recording the change on the timeline. `onlyFrom` restricts which statuses may transition.
 */
export async function setLeadStatus(
  db: DbOrTx,
  ctx: Pick<TenantContext, "organizationId" | "userId" | "actorLabel">,
  leadId: string,
  status: LeadStatus,
  opts: { onlyFrom?: LeadStatus[]; extra?: Record<string, unknown> } = {},
) {
  const lead = await db.query.leads.findFirst({ where: and(eq(schema.leads.id, leadId), eq(schema.leads.organizationId, ctx.organizationId)), columns: { status: true } });
  if (!lead) return false;
  if (lead.status === status) return false;
  if (opts.onlyFrom && !opts.onlyFrom.includes(lead.status)) return false;
  const now = new Date();
  await db
    .update(schema.leads)
    .set({ status, ...(status === "WON" ? { wonAt: now } : {}), ...(status === "LOST" ? { lostAt: now } : {}), ...(opts.extra as Partial<typeof schema.leads.$inferInsert>), updatedAt: now })
    .where(eq(schema.leads.id, leadId));
  await addActivity(db, ctx, leadId, "STATUS_CHANGED", `Status changed from ${lead.status} to ${status}`, { from: lead.status, to: status });
  return true;
}

export async function touchLeadContact(db: DbOrTx, leadId: string, at = new Date()) {
  await db.update(schema.leads).set({ lastContactAt: at, updatedAt: at }).where(eq(schema.leads.id, leadId));
}

/** Members list for assignment dropdowns — minimal columns, tenant scoped. */
export async function listAssignees(ctx: TenantContext) {
  const db = await getDb();
  return db
    .select({ id: schema.users.id, firstName: schema.users.firstName, lastName: schema.users.lastName, role: schema.memberships.role })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.memberships.userId, schema.users.id))
    .where(and(eq(schema.memberships.organizationId, ctx.organizationId), isNull(schema.users.deletedAt)))
    .orderBy(asc(schema.users.firstName));
}

export { ACTIVE_STATUSES };
