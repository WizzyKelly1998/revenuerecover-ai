"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Bot, CheckCircle2, ExternalLink, Hand, Pause, Play, Search, Send, StickyNote, UserRound } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPost, ApiError } from "@/lib/client/api";
import { cn, formatDateTime, formatPhone, STATUS_LABELS, timeAgo } from "@/lib/utils";
import { Avatar, Badge, Card, EmptyState, Input, SegmentedTabs, Select, Skeleton, statusTone, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "./page-header";

type Filter = "all" | "needs_human" | "ai" | "human" | "unread" | "resolved";
interface ConvoRow {
  id: string; leadId: string | null; handler: string; status: string; unreadCount: number; lastMessageAt: string | null; lastMessagePreview: string | null; handoffReason: string | null; aiTurns: number;
  contact: { id: string; firstName: string | null; lastName: string | null; phoneE164: string; smsOptOutAt: string | null };
}
interface Message { id: string; direction: "INBOUND" | "OUTBOUND"; sender: "CUSTOMER" | "AI" | "USER" | "SYSTEM"; body: string; status: string; createdAt: string; metadata: Record<string, unknown> | null; errorMessage: string | null }
interface Detail {
  conversation: { id: string; handler: "AI" | "HUMAN" | "PAUSED"; status: string; handoffReason: string | null; assignedToUserId: string | null; leadId: string | null; aiTurns: number; channel: string };
  contact: { id: string; firstName: string | null; lastName: string | null; phoneE164: string; smsOptOutAt: string | null };
  messages: Message[];
  lead: { id: string; status: string; serviceRequested: string | null; priority: string; details: Record<string, string> } | null;
}

export function ConversationsView({ selectedId, canTakeover, canWrite }: { selectedId?: string; canTakeover: boolean; canWrite: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const [filter, setFilter] = React.useState<Filter>((params.get("filter") as Filter) ?? "all");
  const [search, setSearch] = React.useState("");
  const q = new URLSearchParams({ filter, pageSize: "50" });
  if (search) q.set("search", search);
  const list = useApi<{ items: ConvoRow[]; total: number }>(`/api/v1/conversations?${q}`, { pollMs: 15_000 });
  const needsHuman = useApi<{ total: number }>("/api/v1/conversations?filter=needs_human&pageSize=1", { pollMs: 15_000 });
  const showList = !selectedId;

  return (
    <div className="mx-auto max-w-[1380px]">
      <PageHeader title="Conversations" description="Every text thread, with the assistant or your team in control." className="mb-4 hidden lg:flex" />
      <div className="grid gap-4 lg:grid-cols-[360px_1fr] lg:items-start">
        <Card className={cn("overflow-hidden lg:sticky lg:top-[72px] lg:flex lg:h-[calc(100vh-110px)] lg:flex-col", !showList && "hidden lg:flex")}>
          <div className="space-y-2 border-b border-border p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or phone" className="h-9 pl-9" aria-label="Search conversations" />
            </div>
            <SegmentedTabs ariaLabel="Filter" value={filter} onChange={setFilter} className="w-full overflow-x-auto" options={[{ value: "all", label: "Open" }, { value: "needs_human", label: "Needs you", count: needsHuman.data?.total }, { value: "ai", label: "Assistant" }, { value: "human", label: "Team" }, { value: "resolved", label: "Done" }]} />
          </div>
          <ul className="flex-1 divide-y divide-border overflow-y-auto scrollbar-thin">
            {list.loading && !list.data ? [0, 1, 2, 3, 4].map((i) => <li key={i} className="p-3"><Skeleton className="h-14 w-full" /></li>) : null}
            {list.data?.items.map((c) => {
              const name = [c.contact.firstName, c.contact.lastName].filter(Boolean).join(" ") || formatPhone(c.contact.phoneE164);
              const active = c.id === selectedId;
              return (
                <li key={c.id}>
                  <Link href={`/app/conversations/${c.id}`} className={cn("flex gap-3 px-3 py-3 transition-colors hover:bg-bg-subtle", active && "bg-signal-soft/40")}>
                    <Avatar first={c.contact.firstName} last={c.contact.lastName} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={cn("truncate text-[13.5px]", c.unreadCount ? "font-semibold" : "font-medium")}>{name}</span>
                        <span className="shrink-0 text-[11px] text-fg-subtle">{timeAgo(c.lastMessageAt)}</span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5">
                        {c.status === "NEEDS_HUMAN" ? <Badge tone="amber">Needs you</Badge> : c.handler === "AI" ? <span className="inline-flex items-center gap-1 text-[11px] text-signal-strong"><Bot className="h-3 w-3" /> Assistant</span> : c.handler === "PAUSED" ? <span className="text-[11px] text-fg-subtle">Paused</span> : <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted"><UserRound className="h-3 w-3" /> Team</span>}
                        {c.unreadCount ? <span className="ml-auto rounded-full bg-signal px-1.5 text-[10px] font-semibold text-white">{c.unreadCount}</span> : null}
                      </span>
                      <span className="mt-0.5 block truncate text-[12.5px] text-fg-muted">{c.handoffReason && c.status === "NEEDS_HUMAN" ? c.handoffReason : c.lastMessagePreview ?? "No messages yet"}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
            {list.data && !list.data.items.length ? <li><EmptyState title="Nothing here" description={filter === "needs_human" ? "The assistant has not needed help." : "Conversations start automatically after a missed call or text."} className="m-3 py-10" /></li> : null}
          </ul>
        </Card>
        <div className={cn(showList && "hidden lg:block")}>
          {selectedId ? <Thread id={selectedId} canTakeover={canTakeover} canWrite={canWrite} onChanged={() => list.refetch()} /> : (
            <Card className="hidden h-[calc(100vh-110px)] items-center justify-center lg:flex">
              <EmptyState title="Pick a conversation" description="Select a thread on the left to read it, take over from the assistant, or reply." className="border-0 bg-transparent" />
            </Card>
          )}
        </div>
      </div>
      <div className="hidden">{router ? null : null}</div>
    </div>
  );
}

function Thread({ id, canTakeover, canWrite, onChanged }: { id: string; canTakeover: boolean; canWrite: boolean; onChanged: () => void }) {
  const toast = useToast();
  const { data, loading, refetch, setData } = useApi<Detail>(`/api/v1/conversations/${id}?markRead=1`, { pollMs: 8000 });
  const assignees = useApi<{ assignees: Array<{ id: string; firstName: string; lastName: string }> }>("/api/v1/leads?include=assignees&pageSize=1");
  const [draft, setDraft] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const bottom = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [data?.messages.length]);

  async function act(action: string, body?: unknown, okMsg?: string) {
    setBusy(true);
    try {
      await apiPost(`/api/v1/conversations/${id}/${action}`, body ?? {});
      if (okMsg) toast.success(okMsg);
      refetch();
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    const text = draft;
    setDraft("");
    // Optimistic append
    setData((d) => (d ? { ...d, messages: [...d.messages, { id: `tmp-${Date.now()}`, direction: "OUTBOUND", sender: "USER", body: text, status: "QUEUED", createdAt: new Date().toISOString(), metadata: null, errorMessage: null }] } : d));
    await act("messages", { body: text });
  }

  if (loading && !data) return <Card className="h-[calc(100vh-110px)] p-4"><Skeleton className="h-full w-full" /></Card>;
  if (!data) return null;
  const { conversation: c, contact, messages, lead } = data;
  const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ") || formatPhone(contact.phoneE164);
  const optedOut = Boolean(contact.smsOptOutAt);

  return (
    <Card className="flex h-[calc(100dvh-140px)] flex-col overflow-hidden lg:h-[calc(100vh-110px)]">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <Link href="/app/conversations" className="text-[13px] text-fg-muted hover:text-fg lg:hidden">← Back</Link>
        <Avatar first={contact.firstName} last={contact.lastName} size={36} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[14.5px] font-semibold">{name}{lead ? <Badge tone={statusTone(lead.status)}>{STATUS_LABELS[lead.status]}</Badge> : null}</p>
          <p className="text-[12px] text-fg-muted tnum">{formatPhone(contact.phoneE164)}{lead?.serviceRequested ? ` · ${lead.serviceRequested}` : ""}</p>
        </div>
        <HandlerPill handler={c.handler} status={c.status} />
        {lead ? <Button href={`/app/leads/${lead.id}`} variant="ghost" size="sm"><ExternalLink className="h-3.5 w-3.5" /> Lead</Button> : null}
      </div>

      {c.status === "NEEDS_HUMAN" && c.handoffReason ? (
        <div className="flex items-start gap-2 border-b border-amber/30 bg-amber-soft/50 px-4 py-2.5 text-[13px]">
          <Hand className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
          <span><span className="font-semibold">The assistant handed this off:</span> {c.handoffReason}</span>
        </div>
      ) : null}

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 scrollbar-thin">
        {messages.map((m) => {
          const internal = Boolean(m.metadata?.internalNote);
          const mine = m.direction === "OUTBOUND";
          return (
            <div key={m.id} className={cn("flex gap-2", mine ? "justify-end" : "justify-start")}>
              {!mine ? <Avatar first={contact.firstName} last={contact.lastName} size={28} className="mt-auto" /> : null}
              <div className={cn("max-w-[78%]", mine && "text-right")}>
                <div className={cn("inline-block rounded-2xl px-3.5 py-2 text-left text-[14px] leading-relaxed", internal ? "border border-dashed border-amber/50 text-fg" : mine ? (m.sender === "AI" ? "border border-signal/40 text-fg" : m.sender === "SYSTEM" ? "border border-border text-fg-muted" : "border border-border-strong bg-bg-subtle text-fg") : "border border-border bg-bg-subtle text-fg")}>{m.body}</div>
                <p className="mt-1 text-[11px] text-fg-subtle">
                  {internal ? "Internal note" : m.sender === "AI" ? "Assistant" : m.sender === "SYSTEM" ? "Automation" : m.sender === "USER" ? "You / team" : name} · {formatDateTime(m.createdAt)}
                  {mine && !internal ? <> · <span className={cn(m.status === "FAILED" || m.status === "UNDELIVERED" ? "text-rose" : "")}>{m.status.toLowerCase()}</span></> : null}
                  {m.errorMessage ? <span className="text-rose"> — {m.errorMessage}</span> : null}
                </p>
              </div>
              {mine ? <Avatar tone={m.sender === "AI" ? "ai" : "human"} size={28} className="mt-auto" /> : null}
            </div>
          );
        })}
        <div ref={bottom} />
      </div>

      <div className="border-t border-border bg-bg-subtle/40 p-3">
        {canTakeover ? (
          <div className="mb-2 flex items-center gap-2 overflow-x-auto pb-0.5 [&>*]:shrink-0">
            {c.handler === "AI" ? <Button size="sm" variant="secondary" onClick={() => act("takeover", {}, "You are now handling this conversation")} loading={busy}><Hand className="h-3.5 w-3.5" /> Take over</Button> : <Button size="sm" variant="secondary" onClick={() => act("resume", {}, "Assistant resumed")} loading={busy}><Play className="h-3.5 w-3.5" /> Hand back to assistant</Button>}
            {c.handler !== "PAUSED" ? <Button size="sm" variant="ghost" onClick={() => act("pause", {}, "Assistant paused")}><Pause className="h-3.5 w-3.5" /> Pause</Button> : null}
            {c.status !== "RESOLVED" ? <Button size="sm" variant="ghost" onClick={() => act("resolve", { resolved: true }, "Marked resolved")}><CheckCircle2 className="h-3.5 w-3.5" /> Resolve</Button> : <Button size="sm" variant="ghost" onClick={() => act("resolve", { resolved: false })}>Reopen</Button>}
            <Select value={c.assignedToUserId ?? ""} onChange={(e) => act("assign", { userId: e.target.value || null }, "Assigned")} aria-label="Assign conversation" className="ml-auto hidden h-8 w-40 text-[13px] sm:block">
              <option value="">Unassigned</option>
              {assignees.data?.assignees.map((a) => <option key={a.id} value={a.id}>{a.firstName} {a.lastName}</option>)}
            </Select>
          </div>
        ) : null}
        {optedOut ? (
          <p className="rounded-lg border border-border bg-bg-elevated px-3 py-2 text-[13px] text-fg-muted">This customer opted out of text messages. They can text START to opt back in.</p>
        ) : canWrite ? (
          <form onSubmit={send} className="flex items-end gap-2">
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(e); } }} placeholder={c.handler === "AI" ? "Reply here — this takes over from the assistant" : "Reply to the customer…"} className="min-h-[42px] max-h-32 flex-1 resize-none" rows={1} aria-label="Message" />
            <Button type="submit" disabled={!draft.trim()} loading={busy} aria-label="Send"><Send className="h-4 w-4" /></Button>
          </form>
        ) : null}
        {canWrite ? (
          <div className="mt-2 hidden items-center gap-2 sm:flex">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Internal note (not sent to customer)" className="h-8 text-[13px]" aria-label="Internal note" onKeyDown={(e) => { if (e.key === "Enter" && note.trim()) { act("notes", { note }); setNote(""); } }} />
            <Button size="sm" variant="ghost" disabled={!note.trim()} onClick={() => { act("notes", { note }); setNote(""); }}><StickyNote className="h-3.5 w-3.5" /> Note</Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function HandlerPill({ handler, status }: { handler: string; status: string }) {
  if (status === "RESOLVED" || status === "CLOSED") return <Badge tone="neutral">{STATUS_LABELS[status]}</Badge>;
  if (status === "NEEDS_HUMAN") return <Badge tone="amber" dot>Needs a person</Badge>;
  if (handler === "AI") return <Badge tone="signal" dot><Bot className="h-3 w-3" /> Assistant handling</Badge>;
  if (handler === "PAUSED") return <Badge tone="neutral">Assistant paused</Badge>;
  return <Badge tone="blue" dot><UserRound className="h-3 w-3" /> Team handling</Badge>;
}
