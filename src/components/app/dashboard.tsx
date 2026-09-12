"use client";

import * as React from "react";
import Link from "next/link";
import { Area, AreaChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowUpRight, CalendarDays, DollarSign, MessageSquare, PhoneMissed, Sparkles, TrendingUp, UserCheck, Users } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { cn, formatMoney, formatNumber, formatPercent, STATUS_LABELS, timeAgo, formatDateTime } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, EmptyState, Skeleton, statusTone } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { PageHeader } from "./page-header";
import { RangePicker, useRange } from "./range-picker";

interface Dashboard {
  range: { from: string; to: string; label: string };
  current: Record<string, number | null>;
  previous: Record<string, number | null>;
  rates: { conversionRate: number | null; responseRate: number | null; recoveryRate: number | null; humanTakeoverRate: number | null };
  series: Array<{ date: string; missedCalls: number; leads: number; recoveredCents: number; appointments: number; messages: number }>;
  upcoming: Array<{ id: string; title: string; startsAt: string; status: string; contact: { firstName: string | null; lastName: string | null } }>;
  recentLeads: Array<{ id: string; status: string; source: string; serviceRequested: string | null; estimatedValueCents: number | null; createdAt: string; priority: string; contact: { firstName: string | null; lastName: string | null; phoneE164: string } }>;
  needsHuman: Array<{ id: string; handoffReason: string | null; lastMessageAt: string | null; lastMessagePreview: string | null; contact: { firstName: string | null; lastName: string | null; phoneE164: string } }>;
}

function delta(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null) return null;
  if (prev === 0) return cur === 0 ? 0 : null;
  return Math.round(((cur - prev) / prev) * 100);
}

export function DashboardView({ firstName, isDemo, onboardingCompleted }: { firstName: string; isDemo: boolean; onboardingCompleted: boolean }) {
  const range = useRange();
  const { data, loading, error } = useApi<Dashboard>(`/api/v1/analytics?view=dashboard&${range.query}`, { pollMs: 60_000 });
  const c = data?.current ?? {};
  const p = data?.previous ?? {};
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={`${greeting}, ${firstName}.`} description={data ? `${data.range.label}: ${formatNumber(c.missedCalls)} missed call${c.missedCalls === 1 ? "" : "s"} caught, ${formatMoney(c.revenueRecoveredCents)} recovered.` : "Loading your numbers…"} actions={<RangePicker {...range} />} />

      {error ? (
        <Card className="mb-6 border-rose/30 p-4 text-sm text-rose">{error.message}</Card>
      ) : null}

      {!onboardingCompleted && !isDemo ? (
        <Card className="mb-6 flex flex-col gap-3 border-signal/30 bg-gradient-to-r from-signal-soft/70 to-transparent p-5 sm:flex-row sm:items-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-signal text-white">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <p className="font-semibold">Your assistant is not live yet</p>
            <p className="text-sm text-fg-muted">Finish setup to start catching missed calls. It takes about ten minutes.</p>
          </div>
          <Button href="/app/onboarding" variant="signal">
            Continue setup <ArrowUpRight className="h-4 w-4" />
          </Button>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <HeroStat loading={loading} label="Revenue recovered" value={formatMoney(c.revenueRecoveredCents)} delta={delta(c.revenueRecoveredCents, p.revenueRecoveredCents)} icon={<DollarSign className="h-4 w-4" />} tone="signal" primary />
        <HeroStat loading={loading} label="Potential revenue" value={formatMoney(c.potentialRevenueCents)} delta={delta(c.potentialRevenueCents, p.potentialRevenueCents)} icon={<TrendingUp className="h-4 w-4" />} hint="open pipeline" />
        <HeroStat loading={loading} label="Missed calls" value={formatNumber(c.missedCalls)} delta={delta(c.missedCalls, p.missedCalls)} icon={<PhoneMissed className="h-4 w-4" />} tone="amber" invert hint={`${formatPercent(data?.rates.responseRate)} texted back`} />
        <HeroStat loading={loading} label="Recovered leads" value={formatNumber(c.recoveredLeads)} delta={delta(c.recoveredLeads, p.recoveredLeads)} icon={<UserCheck className="h-4 w-4" />} hint={`${formatPercent(data?.rates.recoveryRate)} of missed calls`} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-6">
        <MiniStat loading={loading} label="Appointments" value={formatNumber(c.appointments)} icon={<CalendarDays className="h-3.5 w-3.5" />} />
        <MiniStat loading={loading} label="Active conversations" value={formatNumber(c.activeConversations)} icon={<MessageSquare className="h-3.5 w-3.5" />} />
        <MiniStat loading={loading} label="AI conversations" value={formatNumber(c.aiConversations)} icon={<Sparkles className="h-3.5 w-3.5" />} />
        <MiniStat loading={loading} label="Follow-ups sent" value={formatNumber(c.followUpsSent)} icon={<ArrowUpRight className="h-3.5 w-3.5" />} />
        <MiniStat loading={loading} label="Conversion rate" value={formatPercent(data?.rates.conversionRate)} icon={<TrendingUp className="h-3.5 w-3.5" />} />
        <MiniStat loading={loading} label="Needs you" value={formatNumber(c.pendingHumanActions)} icon={<Users className="h-3.5 w-3.5" />} tone={(c.pendingHumanActions ?? 0) > 0 ? "amber" : undefined} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Recovery over time" description="Missed calls caught and revenue recovered per day." />
          <CardBody>
            {loading || !data ? (
              <Skeleton className="h-[260px] w-full" />
            ) : data.series.every((s) => s.missedCalls === 0 && s.recoveredCents === 0 && s.leads === 0) ? (
              <EmptyState title="No activity in this range yet" description={isDemo ? "Run a scenario from the Demo page to generate activity." : "Once your number is connected, every missed call and recovered dollar shows up here."} className="py-10" />
            ) : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.series} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--signal)" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="var(--signal)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" tickFormatter={(d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })} tick={{ fontSize: 11, fill: "var(--fg-subtle)" }} axisLine={false} tickLine={false} minTickGap={24} />
                    <YAxis yAxisId="money" tickFormatter={(v: number) => formatMoney(v, { compact: true })} tick={{ fontSize: 11, fill: "var(--fg-subtle)" }} axisLine={false} tickLine={false} width={56} />
                    <YAxis yAxisId="count" orientation="right" tick={{ fontSize: 11, fill: "var(--fg-subtle)" }} axisLine={false} tickLine={false} width={28} allowDecimals={false} />
                    <Tooltip content={<ChartTip />} cursor={{ stroke: "var(--border-strong)" }} />
                    <Bar yAxisId="count" dataKey="missedCalls" name="Missed calls" fill="var(--amber)" radius={[4, 4, 0, 0]} maxBarSize={18} opacity={0.85} />
                    <Area yAxisId="money" type="monotone" dataKey="recoveredCents" name="Recovered" stroke="var(--signal)" strokeWidth={2} fill="url(#rev)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Needs a person" description="The assistant handed these off." action={<Link href="/app/conversations?filter=needs_human" className="text-[13px] font-medium text-signal-strong hover:underline">View all</Link>} />
          <CardBody className="space-y-2">
            {loading ? (
              [0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)
            ) : data?.needsHuman.length ? (
              data.needsHuman.map((n) => (
                <Link key={n.id} href={`/app/conversations/${n.id}`} className="block rounded-xl border border-amber/30 bg-amber-soft/40 p-3 transition-colors hover:bg-amber-soft/70">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13px] font-semibold">{[n.contact.firstName, n.contact.lastName].filter(Boolean).join(" ") || n.contact.phoneE164}</p>
                    <span className="shrink-0 text-[11px] text-fg-subtle">{timeAgo(n.lastMessageAt)}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[12.5px] text-fg-muted">{n.handoffReason ?? n.lastMessagePreview}</p>
                </Link>
              ))
            ) : (
              <EmptyState title="Nothing waiting on you" description="Escalations from the assistant will appear here." className="py-8" />
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Recent leads" action={<Link href="/app/leads" className="text-[13px] font-medium text-signal-strong hover:underline">All leads</Link>} />
          <CardBody className="px-0 pb-2">
            {loading ? (
              <div className="space-y-2 px-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
            ) : data?.recentLeads.length ? (
              <ul className="divide-y divide-border">
                {data.recentLeads.map((l) => (
                  <li key={l.id}>
                    <Link href={`/app/leads/${l.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-bg-subtle">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-bg-inset text-[11px] font-semibold text-fg-muted">{((l.contact.firstName?.[0] ?? "") + (l.contact.lastName?.[0] ?? "")).toUpperCase() || "?"}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">{[l.contact.firstName, l.contact.lastName].filter(Boolean).join(" ") || l.contact.phoneE164}</span>
                        <span className="block truncate text-[12px] text-fg-muted">{l.serviceRequested ?? STATUS_LABELS[l.source] ?? l.source}</span>
                      </span>
                      <span className="hidden text-[13px] tnum text-fg-muted sm:block">{l.estimatedValueCents ? formatMoney(l.estimatedValueCents) : "—"}</span>
                      <Badge tone={statusTone(l.status)}>{STATUS_LABELS[l.status] ?? l.status}</Badge>
                      <span className="hidden w-14 text-right text-[11px] text-fg-subtle sm:block">{timeAgo(l.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No leads yet" description="Leads are created automatically from missed calls and texts." className="mx-5 py-8" action={<Button href="/app/leads?new=1" variant="secondary" size="sm">Add a lead</Button>} />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Upcoming appointments" action={<Link href="/app/appointments" className="text-[13px] font-medium text-signal-strong hover:underline">Calendar</Link>} />
          <CardBody className="space-y-2">
            {loading ? (
              [0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)
            ) : data?.upcoming.length ? (
              data.upcoming.map((a) => (
                <div key={a.id} className={cn("flex items-center gap-3 rounded-xl border p-3", a.status === "PENDING_CONFIRMATION" ? "border-amber/30 bg-amber-soft/30" : "border-border")}>
                  <div className="flex h-10 w-10 flex-col items-center justify-center rounded-lg bg-bg-subtle text-center leading-none">
                    <span className="text-[10px] font-medium uppercase text-fg-subtle">{formatDateTime(a.startsAt, { month: "short", day: undefined, hour: undefined, minute: undefined })}</span>
                    <span className="text-[15px] font-semibold tnum">{formatDateTime(a.startsAt, { month: undefined, day: "numeric", hour: undefined, minute: undefined })}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{[a.contact.firstName, a.contact.lastName].filter(Boolean).join(" ") || a.title}</p>
                    <p className="text-[12px] text-fg-muted">{formatDateTime(a.startsAt, { month: undefined, day: undefined, weekday: "short" })} · {a.title}</p>
                  </div>
                  {a.status === "PENDING_CONFIRMATION" ? <Badge tone="amber">Confirm</Badge> : null}
                </div>
              ))
            ) : (
              <EmptyState title="Nothing scheduled" description="Appointments the assistant proposes land here for confirmation." className="py-8" />
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function HeroStat({ label, value, delta: d, icon, tone, hint, loading, primary, invert }: { label: string; value: string; delta: number | null; icon: React.ReactNode; tone?: "signal" | "amber"; hint?: string; loading: boolean; primary?: boolean; invert?: boolean }) {
  const good = d != null && (invert ? d < 0 : d > 0);
  const bad = d != null && (invert ? d > 0 : d < 0);
  return (
    <Card className={cn("relative overflow-hidden p-4 sm:p-5", primary && "bg-gradient-to-br from-bg-elevated to-signal-soft/40")}>
      <div className="flex items-center justify-between">
        <p className="text-[12.5px] font-medium text-fg-muted">{label}</p>
        <span className={cn("rounded-lg p-1.5", tone === "signal" ? "bg-signal-soft text-signal-strong" : tone === "amber" ? "bg-amber-soft text-amber" : "bg-bg-subtle text-fg-muted")}>{icon}</span>
      </div>
      {loading ? <Skeleton className="mt-3 h-8 w-24" /> : <p className="mt-2 text-[26px] font-semibold leading-none tracking-[-0.02em] tnum sm:text-[30px]">{value}</p>}
      <div className="mt-2 flex items-center gap-2 text-[12px]">
        {d != null ? <span className={cn("rounded-full px-1.5 py-0.5 font-medium tnum", good ? "bg-signal-soft text-signal-strong" : bad ? "bg-rose-soft text-rose" : "bg-bg-subtle text-fg-muted")}>{d > 0 ? "+" : ""}{d}%</span> : null}
        <span className="truncate text-fg-subtle">{hint ?? "vs previous period"}</span>
      </div>
    </Card>
  );
}

function MiniStat({ label, value, icon, loading, tone }: { label: string; value: string; icon: React.ReactNode; loading: boolean; tone?: "amber" }) {
  return (
    <Card className="flex items-center gap-3 px-4 py-3">
      <span className={cn("rounded-md p-1.5", tone === "amber" ? "bg-amber-soft text-amber" : "bg-bg-subtle text-fg-subtle")}>{icon}</span>
      <div className="min-w-0">
        <p className="truncate text-[11.5px] text-fg-muted">{label}</p>
        {loading ? <Skeleton className="mt-1 h-4 w-10" /> : <p className="text-[17px] font-semibold leading-tight tnum">{value}</p>}
      </div>
    </Card>
  );
}

function ChartTip({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; dataKey: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-bg-elevated px-3 py-2 text-[12px] shadow-md">
      <p className="mb-1 font-medium">{label ? new Date(label + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : ""}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex justify-between gap-4 text-fg-muted">
          <span>{p.name}</span>
          <span className="font-medium text-fg tnum">{p.dataKey === "recoveredCents" ? formatMoney(p.value) : p.value}</span>
        </p>
      ))}
    </div>
  );
}
