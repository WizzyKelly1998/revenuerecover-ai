import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";
import { upcomingForDashboard } from "./appointment.service";

export type RangeKey = "today" | "yesterday" | "7d" | "30d" | "custom";

export interface DateRange {
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
  label: string;
}

/** Resolve a range key into UTC bounds. The dashboard passes the org timezone offset via `tzOffsetMinutes` for day boundaries. */
export function resolveRange(key: RangeKey, opts: { from?: Date; to?: Date; tzOffsetMinutes?: number } = {}): DateRange {
  const offset = (opts.tzOffsetMinutes ?? 0) * 60_000;
  const now = new Date();
  const localMidnight = (d: Date) => {
    const shifted = new Date(d.getTime() - offset);
    shifted.setUTCHours(0, 0, 0, 0);
    return new Date(shifted.getTime() + offset);
  };
  const dayMs = 86_400_000;
  let from: Date;
  let to: Date;
  let label: string;
  switch (key) {
    case "today":
      from = localMidnight(now);
      to = new Date(from.getTime() + dayMs);
      label = "Today";
      break;
    case "yesterday":
      to = localMidnight(now);
      from = new Date(to.getTime() - dayMs);
      label = "Yesterday";
      break;
    case "7d":
      to = new Date(localMidnight(now).getTime() + dayMs);
      from = new Date(to.getTime() - 7 * dayMs);
      label = "Last 7 days";
      break;
    case "custom":
      from = opts.from ?? new Date(now.getTime() - 30 * dayMs);
      to = opts.to ?? now;
      label = "Custom range";
      break;
    default:
      to = new Date(localMidnight(now).getTime() + dayMs);
      from = new Date(to.getTime() - 30 * dayMs);
      label = "Last 30 days";
  }
  const span = to.getTime() - from.getTime();
  return { from, to, previousFrom: new Date(from.getTime() - span), previousTo: from, label };
}

interface Totals {
  missedCalls: number;
  totalCalls: number;
  recoveredLeads: number;
  newLeads: number;
  activeConversations: number;
  aiConversations: number;
  appointments: number;
  wonLeads: number;
  revenueRecoveredCents: number;
  potentialRevenueCents: number;
  messagesSent: number;
  messagesReceived: number;
  followUpsSent: number;
  pendingHumanActions: number;
  respondedMissedCalls: number;
  handoffs: number;
  avgAiLatencyMs: number | null;
}

async function totals(organizationId: string, from: Date, to: Date): Promise<Totals> {
  const db = await getDb();
  const within = (col: typeof schema.calls.startedAt) => and(gte(col, from), lt(col, to));
  const org = eq(schema.leads.organizationId, organizationId);

  const [calls] = await db
    .select({
      total: sql<number>`count(*)::int`,
      missed: sql<number>`count(*) filter (where ${schema.calls.status} in ('MISSED','BUSY','FAILED','VOICEMAIL'))::int`,
      responded: sql<number>`count(*) filter (where ${schema.calls.recoveryTriggeredAt} is not null)::int`,
    })
    .from(schema.calls)
    .where(and(eq(schema.calls.organizationId, organizationId), within(schema.calls.startedAt)));

  const [leads] = await db
    .select({
      newLeads: sql<number>`count(*)::int`,
      recovered: sql<number>`count(*) filter (where ${schema.leads.source} = 'MISSED_CALL' and ${schema.leads.status} not in ('NEW','LOST','DO_NOT_CONTACT'))::int`,
      potential: sql<number>`coalesce(sum(${schema.leads.estimatedValueCents}) filter (where ${schema.leads.status} in ('NEW','CONTACTED','QUALIFIED','APPOINTMENT_BOOKED','ESTIMATE_SENT')), 0)::int`,
    })
    .from(schema.leads)
    .where(and(org, isNull(schema.leads.deletedAt), gte(schema.leads.createdAt, from), lt(schema.leads.createdAt, to)));

  const [won] = await db
    .select({ won: sql<number>`count(*)::int`, revenue: sql<number>`coalesce(sum(coalesce(${schema.leads.recoveredValueCents}, ${schema.leads.estimatedValueCents}, 0)), 0)::int` })
    .from(schema.leads)
    .where(and(org, isNull(schema.leads.deletedAt), eq(schema.leads.status, "WON"), gte(schema.leads.wonAt, from), lt(schema.leads.wonAt, to)));

  const [convos] = await db
    .select({
      active: sql<number>`count(*) filter (where ${schema.conversations.status} in ('OPEN','WAITING_CUSTOMER','NEEDS_HUMAN'))::int`,
      ai: sql<number>`count(*) filter (where ${schema.conversations.aiTurns} > 0)::int`,
      needsHuman: sql<number>`count(*) filter (where ${schema.conversations.status} = 'NEEDS_HUMAN')::int`,
      handoffs: sql<number>`count(*) filter (where ${schema.conversations.handoffReason} is not null)::int`,
    })
    .from(schema.conversations)
    .where(and(eq(schema.conversations.organizationId, organizationId), gte(schema.conversations.createdAt, from), lt(schema.conversations.createdAt, to)));

  const [msgs] = await db
    .select({
      sent: sql<number>`count(*) filter (where ${schema.messages.direction} = 'OUTBOUND' and ${schema.messages.sender} <> 'SYSTEM' or (${schema.messages.direction} = 'OUTBOUND' and (${schema.messages.metadata}->>'internalNote') is null))::int`,
      received: sql<number>`count(*) filter (where ${schema.messages.direction} = 'INBOUND')::int`,
      followUps: sql<number>`count(*) filter (where ${schema.messages.sourceKey} like 'followup:%' or ${schema.messages.sourceKey} like 'auto:%')::int`,
    })
    .from(schema.messages)
    .where(and(eq(schema.messages.organizationId, organizationId), gte(schema.messages.createdAt, from), lt(schema.messages.createdAt, to)));

  const [appts] = await db
    .select({ n: sql<number>`count(*) filter (where ${schema.appointments.status} in ('CONFIRMED','COMPLETED','PENDING_CONFIRMATION'))::int` })
    .from(schema.appointments)
    .where(and(eq(schema.appointments.organizationId, organizationId), gte(schema.appointments.createdAt, from), lt(schema.appointments.createdAt, to)));

  const [ai] = await db
    .select({ avg: sql<number | null>`avg(${schema.aiUsageRecords.latencyMs})::int` })
    .from(schema.aiUsageRecords)
    .where(and(eq(schema.aiUsageRecords.organizationId, organizationId), gte(schema.aiUsageRecords.createdAt, from), lt(schema.aiUsageRecords.createdAt, to)));

  const [pending] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.conversations)
    .where(and(eq(schema.conversations.organizationId, organizationId), eq(schema.conversations.status, "NEEDS_HUMAN")));

  return {
    missedCalls: calls.missed,
    totalCalls: calls.total,
    respondedMissedCalls: calls.responded,
    recoveredLeads: leads.recovered,
    newLeads: leads.newLeads,
    potentialRevenueCents: leads.potential,
    wonLeads: won.won,
    revenueRecoveredCents: won.revenue,
    activeConversations: convos.active,
    aiConversations: convos.ai,
    handoffs: convos.handoffs,
    appointments: appts.n,
    messagesSent: msgs.sent,
    messagesReceived: msgs.received,
    followUpsSent: msgs.followUps,
    pendingHumanActions: pending.n,
    avgAiLatencyMs: ai.avg ?? null,
  };
}

function pct(n: number, d: number): number | null {
  return d > 0 ? Math.round((n / d) * 1000) / 10 : null;
}

export async function getDashboard(ctx: TenantContext, range: DateRange) {
  requirePermission(ctx, "analytics:read");
  const [current, previous, series, upcoming, recentLeads, needsHuman] = await Promise.all([
    totals(ctx.organizationId, range.from, range.to),
    totals(ctx.organizationId, range.previousFrom, range.previousTo),
    dailySeries(ctx.organizationId, range.from, range.to),
    upcomingForDashboard(ctx, 5),
    recentLeadsList(ctx.organizationId, 6),
    needsHumanList(ctx.organizationId, 5),
  ]);
  const rates = {
    conversionRate: pct(current.wonLeads, current.newLeads),
    responseRate: pct(current.respondedMissedCalls, current.missedCalls),
    recoveryRate: pct(current.recoveredLeads, current.missedCalls),
    humanTakeoverRate: pct(current.handoffs, current.aiConversations),
  };
  return { range: { from: range.from, to: range.to, label: range.label }, current, previous, rates, series, upcoming, recentLeads, needsHuman };
}

export async function dailySeries(organizationId: string, from: Date, to: Date) {
  const db = await getDb();
  const days = Math.max(1, Math.min(120, Math.ceil((to.getTime() - from.getTime()) / 86_400_000)));
  const buckets: Array<{ date: string; missedCalls: number; leads: number; recoveredCents: number; appointments: number; messages: number }> = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(from.getTime() + i * 86_400_000);
    buckets.push({ date: d.toISOString().slice(0, 10), missedCalls: 0, leads: 0, recoveredCents: 0, appointments: 0, messages: 0 });
  }
  const idx = (d: Date) => Math.floor((d.getTime() - from.getTime()) / 86_400_000);
  const put = (d: Date, k: keyof (typeof buckets)[number], v = 1) => {
    const i = idx(d);
    if (i >= 0 && i < buckets.length && k !== "date") (buckets[i][k] as number) += v;
  };
  const [calls, leads, won, appts, msgs] = await Promise.all([
    db.select({ at: schema.calls.startedAt }).from(schema.calls).where(and(eq(schema.calls.organizationId, organizationId), gte(schema.calls.startedAt, from), lt(schema.calls.startedAt, to), inArray(schema.calls.status, ["MISSED", "BUSY", "FAILED", "VOICEMAIL"]))),
    db.select({ at: schema.leads.createdAt }).from(schema.leads).where(and(eq(schema.leads.organizationId, organizationId), isNull(schema.leads.deletedAt), gte(schema.leads.createdAt, from), lt(schema.leads.createdAt, to))),
    db.select({ at: schema.leads.wonAt, v: sql<number>`coalesce(${schema.leads.recoveredValueCents}, ${schema.leads.estimatedValueCents}, 0)::int` }).from(schema.leads).where(and(eq(schema.leads.organizationId, organizationId), eq(schema.leads.status, "WON"), gte(schema.leads.wonAt, from), lt(schema.leads.wonAt, to))),
    db.select({ at: schema.appointments.createdAt }).from(schema.appointments).where(and(eq(schema.appointments.organizationId, organizationId), gte(schema.appointments.createdAt, from), lt(schema.appointments.createdAt, to))),
    db.select({ at: schema.messages.createdAt }).from(schema.messages).where(and(eq(schema.messages.organizationId, organizationId), gte(schema.messages.createdAt, from), lt(schema.messages.createdAt, to))),
  ]);
  for (const c of calls) put(c.at, "missedCalls");
  for (const l of leads) put(l.at, "leads");
  for (const w of won) if (w.at) put(w.at, "recoveredCents", w.v);
  for (const a of appts) put(a.at, "appointments");
  for (const m of msgs) put(m.at, "messages");
  return buckets;
}

async function recentLeadsList(organizationId: string, limit: number) {
  const db = await getDb();
  return db
    .select({ id: schema.leads.id, status: schema.leads.status, source: schema.leads.source, serviceRequested: schema.leads.serviceRequested, estimatedValueCents: schema.leads.estimatedValueCents, createdAt: schema.leads.createdAt, priority: schema.leads.priority, contact: { firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, phoneE164: schema.contacts.phoneE164 } })
    .from(schema.leads)
    .innerJoin(schema.contacts, eq(schema.leads.contactId, schema.contacts.id))
    .where(and(eq(schema.leads.organizationId, organizationId), isNull(schema.leads.deletedAt)))
    .orderBy(sql`${schema.leads.createdAt} desc`)
    .limit(limit);
}

async function needsHumanList(organizationId: string, limit: number) {
  const db = await getDb();
  return db
    .select({ id: schema.conversations.id, handoffReason: schema.conversations.handoffReason, lastMessageAt: schema.conversations.lastMessageAt, lastMessagePreview: schema.conversations.lastMessagePreview, contact: { firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, phoneE164: schema.contacts.phoneE164 } })
    .from(schema.conversations)
    .innerJoin(schema.contacts, eq(schema.conversations.contactId, schema.contacts.id))
    .where(and(eq(schema.conversations.organizationId, organizationId), eq(schema.conversations.status, "NEEDS_HUMAN")))
    .orderBy(sql`${schema.conversations.lastMessageAt} desc nulls last`)
    .limit(limit);
}

/** Full analytics page: funnel + sources + AI stats. */
export async function getAnalytics(ctx: TenantContext, range: DateRange) {
  requirePermission(ctx, "analytics:read");
  const db = await getDb();
  const dash = await getDashboard(ctx, range);
  const funnel = await db
    .select({ status: schema.leads.status, n: sql<number>`count(*)::int` })
    .from(schema.leads)
    .where(and(eq(schema.leads.organizationId, ctx.organizationId), isNull(schema.leads.deletedAt), gte(schema.leads.createdAt, range.from), lt(schema.leads.createdAt, range.to)))
    .groupBy(schema.leads.status);
  const sources = await db
    .select({ source: schema.leads.source, n: sql<number>`count(*)::int`, won: sql<number>`count(*) filter (where ${schema.leads.status} = 'WON')::int` })
    .from(schema.leads)
    .where(and(eq(schema.leads.organizationId, ctx.organizationId), isNull(schema.leads.deletedAt), gte(schema.leads.createdAt, range.from), lt(schema.leads.createdAt, range.to)))
    .groupBy(schema.leads.source);
  const [aiStats] = await db
    .select({
      runs: sql<number>`count(*)::int`,
      replied: sql<number>`count(*) filter (where ${schema.aiUsageRecords.outcome} = 'replied')::int`,
      handoff: sql<number>`count(*) filter (where ${schema.aiUsageRecords.outcome} like 'handoff%')::int`,
      blocked: sql<number>`count(*) filter (where ${schema.aiUsageRecords.outcome} like 'blocked%')::int`,
      tokens: sql<number>`coalesce(sum(${schema.aiUsageRecords.inputTokens} + ${schema.aiUsageRecords.outputTokens}), 0)::int`,
      avgLatency: sql<number | null>`avg(${schema.aiUsageRecords.latencyMs})::int`,
    })
    .from(schema.aiUsageRecords)
    .where(and(eq(schema.aiUsageRecords.organizationId, ctx.organizationId), gte(schema.aiUsageRecords.createdAt, range.from), lt(schema.aiUsageRecords.createdAt, range.to)));
  const hourly = await db
    .select({ hour: sql<number>`extract(hour from ${schema.calls.startedAt})::int`, n: sql<number>`count(*)::int` })
    .from(schema.calls)
    .where(and(eq(schema.calls.organizationId, ctx.organizationId), inArray(schema.calls.status, ["MISSED", "BUSY", "FAILED", "VOICEMAIL"]), gte(schema.calls.startedAt, range.from), lt(schema.calls.startedAt, range.to)))
    .groupBy(sql`extract(hour from ${schema.calls.startedAt})`);
  return { ...dash, funnel, sources, ai: aiStats, missedByHour: hourly };
}
