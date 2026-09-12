"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPost, ApiError } from "@/lib/client/api";
import { formatMoney, formatNumber, formatPercent, STATUS_LABELS } from "@/lib/utils";
import { Card, CardBody, CardHeader, EmptyState, Skeleton, Stat } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "./page-header";
import { RangePicker, useRange } from "./range-picker";

interface Analytics {
  range: { label: string };
  current: Record<string, number | null>;
  previous: Record<string, number | null>;
  rates: { conversionRate: number | null; responseRate: number | null; recoveryRate: number | null; humanTakeoverRate: number | null };
  funnel: Array<{ status: string; n: number }>;
  sources: Array<{ source: string; n: number; won: number }>;
  ai: { runs: number; replied: number; handoff: number; blocked: number; tokens: number; avgLatency: number | null };
  missedByHour: Array<{ hour: number; n: number }>;
}

const FUNNEL_ORDER = ["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT", "WON", "LOST", "DO_NOT_CONTACT"];

function pctDelta(cur: number | null | undefined, prev: number | null | undefined) {
  if (cur == null || prev == null || prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

export function AnalyticsView({ canExport }: { canExport: boolean }) {
  const range = useRange();
  const toast = useToast();
  const { data, loading } = useApi<Analytics>(`/api/v1/analytics?${range.query}`);
  const c = data?.current ?? {};
  const p = data?.previous ?? {};
  const funnel = FUNNEL_ORDER.map((s) => ({ status: STATUS_LABELS[s], n: data?.funnel.find((f) => f.status === s)?.n ?? 0, key: s }));
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, label: `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "a" : "p"}`, n: data?.missedByHour.find((x) => x.hour === h)?.n ?? 0 }));

  async function exportData(kind: "leads" | "conversations" | "full") {
    try {
      await apiPost("/api/v1/exports", { kind });
      toast.success("Export started", "We will email you a download link within a few minutes.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Export failed");
    }
  }

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Analytics" description="Where revenue is recovered, where it leaks, and how the assistant is performing." actions={<div className="flex flex-wrap items-center gap-2"><RangePicker {...range} />{canExport ? <Button variant="secondary" onClick={() => exportData("leads")}><Download className="h-4 w-4" /> Export leads</Button> : null}</div>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Revenue recovered" value={loading ? "…" : formatMoney(c.revenueRecoveredCents)} delta={pctDelta(c.revenueRecoveredCents, p.revenueRecoveredCents)} tone="signal" />
        <Stat label="Missed calls" value={loading ? "…" : formatNumber(c.missedCalls)} delta={pctDelta(c.missedCalls, p.missedCalls)} tone="amber" />
        <Stat label="Response rate" value={loading ? "…" : formatPercent(data?.rates.responseRate)} hint="missed calls texted back" />
        <Stat label="Conversion rate" value={loading ? "…" : formatPercent(data?.rates.conversionRate)} hint="leads → won" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Leads recovered" value={loading ? "…" : formatNumber(c.recoveredLeads)} delta={pctDelta(c.recoveredLeads, p.recoveredLeads)} hint={`${formatPercent(data?.rates.recoveryRate)} of missed calls`} />
        <Stat label="Appointments" value={loading ? "…" : formatNumber(c.appointments)} delta={pctDelta(c.appointments, p.appointments)} />
        <Stat label="Human takeover rate" value={loading ? "…" : formatPercent(data?.rates.humanTakeoverRate)} hint="of AI conversations" />
        <Stat label="AI response time" value={loading ? "…" : data?.ai.avgLatency ? `${(data.ai.avgLatency / 1000).toFixed(1)}s` : "—"} hint="average" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Lead funnel" description="Where leads created in this range stand today." />
          <CardBody>
            {loading ? <Skeleton className="h-56" /> : funnel.every((f) => f.n === 0) ? <EmptyState title="No leads in range" className="py-8" /> : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={funnel} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="status" width={110} tick={{ fontSize: 12, fill: "var(--fg-muted)" }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: "var(--bg-subtle)" }} contentStyle={{ borderRadius: 10, border: "1px solid var(--border)", fontSize: 12 }} />
                    <Bar dataKey="n" name="Leads" radius={[0, 6, 6, 0]} maxBarSize={22}>
                      {funnel.map((f) => <Cell key={f.key} fill={f.key === "WON" ? "var(--signal)" : f.key === "LOST" || f.key === "DO_NOT_CONTACT" ? "var(--rose)" : "var(--blue)"} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Missed calls by hour" description="When customers try to reach you and cannot." />
          <CardBody>
            {loading ? <Skeleton className="h-56" /> : hours.every((h) => h.n === 0) ? <EmptyState title="No missed calls in range" className="py-8" /> : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hours} margin={{ left: -20, right: 8 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--fg-subtle)" }} axisLine={false} tickLine={false} interval={2} />
                    <YAxis tick={{ fontSize: 11, fill: "var(--fg-subtle)" }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip cursor={{ fill: "var(--bg-subtle)" }} contentStyle={{ borderRadius: 10, border: "1px solid var(--border)", fontSize: 12 }} />
                    <Bar dataKey="n" name="Missed calls" fill="var(--amber)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Lead sources" />
          <CardBody>
            {loading ? <Skeleton className="h-40" /> : !data?.sources.length ? <EmptyState title="No data yet" className="py-8" /> : (
              <table className="w-full text-sm">
                <thead className="text-[11.5px] uppercase tracking-[0.08em] text-fg-subtle"><tr><th className="py-1 text-left font-medium">Source</th><th className="py-1 text-right font-medium">Leads</th><th className="py-1 text-right font-medium">Won</th><th className="py-1 text-right font-medium">Rate</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {data.sources.sort((a, b) => b.n - a.n).map((s) => (
                    <tr key={s.source}><td className="py-2">{STATUS_LABELS[s.source] ?? s.source}</td><td className="py-2 text-right tnum">{s.n}</td><td className="py-2 text-right tnum">{s.won}</td><td className="py-2 text-right tnum">{formatPercent(s.n ? (s.won / s.n) * 100 : null)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Assistant performance" description="Every AI turn is measured." />
          <CardBody>
            {loading || !data ? <Skeleton className="h-40" /> : (
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div><dt className="text-fg-muted">AI turns</dt><dd className="text-xl font-semibold tnum">{formatNumber(data.ai.runs)}</dd></div>
                <div><dt className="text-fg-muted">Replied</dt><dd className="text-xl font-semibold tnum">{formatNumber(data.ai.replied)}</dd></div>
                <div><dt className="text-fg-muted">Handed to a person</dt><dd className="text-xl font-semibold tnum">{formatNumber(data.ai.handoff)}</dd></div>
                <div><dt className="text-fg-muted">Blocked by guardrails</dt><dd className="text-xl font-semibold tnum">{formatNumber(data.ai.blocked)}</dd></div>
                <div><dt className="text-fg-muted">Messages sent / received</dt><dd className="text-xl font-semibold tnum">{formatNumber(c.messagesSent)} / {formatNumber(c.messagesReceived)}</dd></div>
                <div><dt className="text-fg-muted">Tokens used</dt><dd className="text-xl font-semibold tnum">{formatNumber(data.ai.tokens)}</dd></div>
              </dl>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
