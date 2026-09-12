"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { cn, dayKey, formatDateTime, formatPhone, formatTime, STATUS_LABELS } from "@/lib/utils";
import { Badge, Card, Dialog, EmptyState, Field, Input, SegmentedTabs, Select, Skeleton, statusTone, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "./page-header";

interface Appt { id: string; title: string; serviceType: string | null; status: string; startsAt: string; endsAt: string; location: string | null; notes: string | null; leadId: string | null; assignedToUserId: string | null; createdBy: string; contact: { id: string; firstName: string | null; lastName: string | null; phoneE164: string } }

function startOfWeek(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - x.getDay());
  return x;
}

export function AppointmentsView({ canWrite }: { canWrite: boolean }) {
  const params = useSearchParams();
  const toast = useToast();
  const [view, setView] = React.useState<"week" | "list">("week");
  const [anchor, setAnchor] = React.useState(() => startOfWeek(new Date()));
  const [creating, setCreating] = React.useState(false);
  const focus = params.get("focus");
  const from = view === "week" ? anchor : new Date(Date.now() - 30 * 86_400_000);
  const to = view === "week" ? new Date(anchor.getTime() + 7 * 86_400_000) : new Date(Date.now() + 120 * 86_400_000);
  const { data, loading, refetch } = useApi<{ items: Appt[] }>(`/api/v1/appointments?from=${from.toISOString()}&to=${to.toISOString()}&pageSize=200`);
  const pending = useApi<{ items: Appt[] }>("/api/v1/appointments?status=PENDING_CONFIRMATION&pageSize=50", { pollMs: 30_000 });

  async function setStatus(id: string, status: string, reason?: string) {
    try {
      await apiPatch(`/api/v1/appointments/${id}`, { status, cancellationReason: reason });
      toast.success(status === "CONFIRMED" ? "Appointment confirmed — customer notified" : `Marked ${STATUS_LABELS[status].toLowerCase()}`);
      refetch();
      pending.refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Update failed");
    }
  }

  const days = Array.from({ length: 7 }, (_, i) => new Date(anchor.getTime() + i * 86_400_000));
  const byDay = (d: Date) => (data?.items ?? []).filter((a) => dayKey(a.startsAt) === dayKey(d));

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Appointments" description="Requests from the assistant need your confirmation before the customer is told it is booked." actions={<div className="flex items-center gap-2"><SegmentedTabs ariaLabel="View" value={view} onChange={setView} options={[{ value: "week", label: "Week" }, { value: "list", label: "List" }]} />{canWrite ? <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New</Button> : null}</div>} />

      {pending.data?.items.length ? (
        <Card className="mb-4 border-amber/30">
          <div className="flex items-center gap-2 border-b border-amber/20 bg-amber-soft/40 px-4 py-2.5 text-[13px] font-semibold"><CalendarDays className="h-4 w-4 text-amber" /> {pending.data.items.length} request{pending.data.items.length === 1 ? "" : "s"} waiting for confirmation</div>
          <ul className="divide-y divide-border">
            {pending.data.items.map((a) => (
              <li key={a.id} className={cn("flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center", focus === a.id && "bg-signal-soft/30")}>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium">{[a.contact.firstName, a.contact.lastName].filter(Boolean).join(" ") || formatPhone(a.contact.phoneE164)} · {a.title}</p>
                  <p className="text-[12.5px] text-fg-muted">{formatDateTime(a.startsAt, { weekday: "short" })} – {formatTime(a.endsAt)}{a.location ? ` · ${a.location}` : ""} · requested by {a.createdBy === "AI" ? "the assistant" : a.createdBy.toLowerCase()}</p>
                </div>
                {canWrite ? <div className="flex gap-2"><Button size="sm" variant="signal" onClick={() => setStatus(a.id, "CONFIRMED")}><Check className="h-3.5 w-3.5" /> Confirm</Button><Button size="sm" variant="ghost" onClick={() => setStatus(a.id, "CANCELLED", "Declined by business")}><X className="h-3.5 w-3.5" /> Decline</Button></div> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {view === "week" ? (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <Button variant="ghost" size="sm" onClick={() => setAnchor(new Date(anchor.getTime() - 7 * 86_400_000))} aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></Button>
            <p className="text-sm font-semibold">{anchor.toLocaleDateString("en-US", { month: "long", day: "numeric" })} – {new Date(anchor.getTime() + 6 * 86_400_000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p>
            <div className="flex gap-1"><Button variant="ghost" size="sm" onClick={() => setAnchor(startOfWeek(new Date()))}>Today</Button><Button variant="ghost" size="sm" onClick={() => setAnchor(new Date(anchor.getTime() + 7 * 86_400_000))} aria-label="Next week"><ChevronRight className="h-4 w-4" /></Button></div>
          </div>
          {loading && !data ? <Skeleton className="m-4 h-72" /> : (
            <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-7 sm:divide-x sm:divide-y-0">
              {days.map((d) => {
                const items = byDay(d).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
                const today = d.toDateString() === new Date().toDateString();
                return (
                  <div key={d.toISOString()} className="min-h-[120px] sm:min-h-[320px]">
                    <div className={cn("flex items-baseline gap-1.5 px-3 py-2 text-[12px]", today ? "text-signal-strong" : "text-fg-muted")}>
                      <span className="font-medium uppercase">{d.toLocaleDateString("en-US", { weekday: "short" })}</span>
                      <span className={cn("text-[15px] font-semibold tnum", today && "rounded-full bg-signal px-1.5 text-white")}>{d.getDate()}</span>
                    </div>
                    <div className="space-y-1.5 px-2 pb-3">
                      {items.map((a) => (
                        <div key={a.id} className={cn("rounded-lg border px-2 py-1.5 text-[12px]", a.status === "CONFIRMED" ? "border-signal/30 bg-signal-soft/40" : a.status === "PENDING_CONFIRMATION" ? "border-amber/30 bg-amber-soft/40" : a.status === "COMPLETED" ? "border-border bg-bg-subtle" : "border-border bg-bg-subtle opacity-60", focus === a.id && "ring-2 ring-signal")}>
                          <p className="font-medium tnum">{formatTime(a.startsAt)}</p>
                          <p className="truncate">{[a.contact.firstName, a.contact.lastName].filter(Boolean).join(" ") || a.title}</p>
                          <p className="truncate text-fg-muted">{a.title}</p>
                          {canWrite && (a.status === "CONFIRMED") && new Date(a.endsAt) < new Date() ? <div className="mt-1 flex gap-1"><button onClick={() => setStatus(a.id, "COMPLETED")} className="rounded bg-signal px-1.5 py-0.5 text-[10px] font-medium text-white">Done</button><button onClick={() => setStatus(a.id, "NO_SHOW")} className="rounded bg-bg-inset px-1.5 py-0.5 text-[10px] font-medium">No-show</button></div> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {loading && !data ? <Skeleton className="m-4 h-72" /> : !data?.items.length ? <EmptyState icon={<CalendarDays className="h-5 w-5" />} title="No appointments in this window" className="m-4" /> : (
            <ul className="divide-y divide-border">
              {data.items.map((a) => (
                <li key={a.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                  <div className="flex h-11 w-11 flex-col items-center justify-center rounded-lg bg-bg-subtle leading-none"><span className="text-[10px] uppercase text-fg-subtle">{formatDateTime(a.startsAt, { month: "short", day: undefined, hour: undefined, minute: undefined })}</span><span className="text-[16px] font-semibold tnum">{formatDateTime(a.startsAt, { month: undefined, day: "numeric", hour: undefined, minute: undefined })}</span></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium">{[a.contact.firstName, a.contact.lastName].filter(Boolean).join(" ") || formatPhone(a.contact.phoneE164)} · {a.title}</p>
                    <p className="text-[12.5px] text-fg-muted">{formatDateTime(a.startsAt, { weekday: "short" })}{a.location ? ` · ${a.location}` : ""}{a.leadId ? <> · <Link href={`/app/leads/${a.leadId}`} className="hover:underline">lead</Link></> : null}</p>
                  </div>
                  <Badge tone={statusTone(a.status)}>{STATUS_LABELS[a.status]}</Badge>
                  {canWrite && a.status === "CONFIRMED" ? <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setStatus(a.id, "COMPLETED")}>Completed</Button><Button size="sm" variant="ghost" onClick={() => setStatus(a.id, "CANCELLED", "Cancelled by business")}>Cancel</Button></div> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <NewAppointmentDialog open={creating} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); refetch(); }} />
    </div>
  );
}

export function NewAppointmentDialog({ open, onClose, onCreated, contactId, leadId, defaultTitle }: { open: boolean; onClose: () => void; onCreated: () => void; contactId?: string; leadId?: string | null; defaultTitle?: string }) {
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [f, setF] = React.useState({ contactId: contactId ?? "", title: defaultTitle ?? "Service visit", startsAt: "", duration: "120", location: "", notes: "" });
  const contacts = useApi<{ items: Array<{ id: string; contact: { id: string; firstName: string | null; lastName: string | null; phoneE164: string } }> }>(!contactId && open ? "/api/v1/leads?status=ACTIVE&pageSize=100" : null);
  React.useEffect(() => {
    if (open) setF({ contactId: contactId ?? "", title: defaultTitle ?? "Service visit", startsAt: "", duration: "120", location: "", notes: "" });
  }, [open, contactId, defaultTitle]);
  const leadsByContact = new Map<string, string>();
  contacts.data?.items.forEach((l) => leadsByContact.set(l.contact.id, l.id));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const startsAt = new Date(f.startsAt);
      await apiPost("/api/v1/appointments", { contactId: f.contactId, leadId: leadId ?? leadsByContact.get(f.contactId) ?? null, title: f.title, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + Number(f.duration) * 60_000).toISOString(), location: f.location || undefined, notes: f.notes || undefined, status: "CONFIRMED" });
      toast.success("Appointment confirmed");
      onCreated();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create appointment");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="New appointment" description="Confirmed appointments text the customer a confirmation automatically." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button form="new-appt" type="submit" loading={busy}>Confirm appointment</Button></>}>
      <form id="new-appt" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {!contactId ? (
          <Field label="Customer" htmlFor="ap-contact" className="sm:col-span-2">
            <Select id="ap-contact" required value={f.contactId} onChange={(e) => setF({ ...f, contactId: e.target.value })}>
              <option value="">Choose a lead…</option>
              {contacts.data?.items.map((l) => <option key={l.id} value={l.contact.id}>{[l.contact.firstName, l.contact.lastName].filter(Boolean).join(" ") || formatPhone(l.contact.phoneE164)}</option>)}
            </Select>
          </Field>
        ) : null}
        <Field label="Title" htmlFor="ap-title" className="sm:col-span-2"><Input id="ap-title" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Starts" htmlFor="ap-start"><Input id="ap-start" type="datetime-local" required value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></Field>
        <Field label="Duration" htmlFor="ap-dur"><Select id="ap-dur" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })}><option value="60">1 hour</option><option value="120">2 hours</option><option value="180">3 hours</option><option value="240">4 hours</option><option value="480">Full day</option></Select></Field>
        <Field label="Location" htmlFor="ap-loc" className="sm:col-span-2"><Input id="ap-loc" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Defaults to the customer address" /></Field>
        <Field label="Notes" htmlFor="ap-notes" className="sm:col-span-2"><Textarea id="ap-notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className="min-h-[64px]" /></Field>
      </form>
    </Dialog>
  );
}
