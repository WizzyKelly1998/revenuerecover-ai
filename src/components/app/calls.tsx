"use client";

import * as React from "react";
import Link from "next/link";
import { PhoneIncoming, PhoneMissed } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { cn, formatDateTime, formatPhone } from "@/lib/utils";
import { Badge, Card, EmptyState, SegmentedTabs, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { PageHeader } from "./page-header";

interface Call { id: string; status: string; fromE164: string; toE164: string; durationSeconds: number | null; startedAt: string; leadId: string | null; recoveryTriggeredAt: string | null; contact: { firstName: string | null; lastName: string | null } | null }

export function CallsView() {
  const [filter, setFilter] = React.useState<"ALL" | "MISSED" | "ANSWERED">("ALL");
  const [page, setPage] = React.useState(1);
  const { data, loading } = useApi<{ items: Call[]; total: number; pageSize: number }>(`/api/v1/calls?page=${page}&pageSize=40${filter !== "ALL" ? `&status=${filter}` : ""}`, { pollMs: 30_000 });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader title="Calls" description="Every call to your business number. Missed ones are texted back within seconds." actions={<SegmentedTabs ariaLabel="Filter" value={filter} onChange={(v) => { setFilter(v); setPage(1); }} options={[{ value: "ALL", label: "All" }, { value: "MISSED", label: "Missed" }, { value: "ANSWERED", label: "Answered" }]} />} />
      <Card className="overflow-hidden">
        {loading && !data ? <Skeleton className="m-4 h-64" /> : !data?.items.length ? <EmptyState icon={<PhoneMissed className="h-5 w-5" />} title="No calls yet" description="Once your number is connected, calls appear here in real time." className="m-4" /> : (
          <>
            <ul className="divide-y divide-border">
              {data.items.map((c) => {
                const missed = c.status !== "ANSWERED";
                return (
                  <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                    <span className={cn("flex h-9 w-9 items-center justify-center rounded-full", missed ? "bg-amber-soft text-amber" : "bg-signal-soft text-signal-strong")}>{missed ? <PhoneMissed className="h-4 w-4" /> : <PhoneIncoming className="h-4 w-4" />}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-medium">{c.contact && (c.contact.firstName || c.contact.lastName) ? [c.contact.firstName, c.contact.lastName].filter(Boolean).join(" ") : formatPhone(c.fromE164)}</p>
                      <p className="text-[12.5px] text-fg-muted tnum">{formatPhone(c.fromE164)} → {formatPhone(c.toE164)} · {formatDateTime(c.startedAt, { weekday: "short" })}{c.durationSeconds ? ` · ${c.durationSeconds}s` : ""}</p>
                    </div>
                    <Badge tone={missed ? "amber" : "signal"}>{c.status.toLowerCase()}</Badge>
                    {missed ? <Badge tone={c.recoveryTriggeredAt ? "signal" : "neutral"}>{c.recoveryTriggeredAt ? "Texted back" : "No text-back"}</Badge> : null}
                    {c.leadId ? <Link href={`/app/leads/${c.leadId}`} className="text-[13px] font-medium text-signal-strong hover:underline">Lead</Link> : null}
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[12.5px] text-fg-muted">
              <span>{data.total} call{data.total === 1 ? "" : "s"}</span>
              <div className="flex items-center gap-1"><Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button><span className="px-2 tnum">{page} / {pages}</span><Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button></div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
