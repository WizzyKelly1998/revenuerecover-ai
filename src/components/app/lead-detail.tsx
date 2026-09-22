"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarPlus, FileText, MessageSquare, Phone, StickyNote, Trash2 } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiDelete, apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { cn, formatDateTime, formatMoney, formatPhone, STATUS_LABELS, timeAgo } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, Field, Input, Select, Skeleton, statusTone, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { NewAppointmentDialog } from "./appointments";
import { NewEstimateDialog } from "./estimates";

type Lead = {
  id: string; status: string; priority: string; source: string; serviceRequested: string | null; problemDescription: string | null; location: string | null; assignedToUserId: string | null; notes: string | null; estimatedValueCents: number | null; recoveredValueCents: number | null; isEmergency: boolean; lastContactAt: string | null; nextFollowUpAt: string | null; lostReason: string | null; details: Record<string, string>; createdAt: string;
};
type Contact = { id: string; firstName: string | null; lastName: string | null; phoneE164: string; email: string | null; addressLine1: string | null; city: string | null; state: string | null; postalCode: string | null; smsOptOutAt: string | null; smsConsentSource: string | null };
type Activity = { id: string; type: string; actorLabel: string | null; summary: string; createdAt: string };
interface Detail {
  lead: Lead;
  contact: Contact;
  activities: Activity[];
  conversation: { id: string; handler: string; status: string } | null;
  appointments: Array<{ id: string; title: string; startsAt: string; status: string }>;
  estimates: Array<{ id: string; title: string; amountCents: number; status: string; sentAt: string | null }>;
  calls: Array<{ id: string; status: string; startedAt: string; durationSeconds: number | null }>;
  tasks: Array<{ id: string; title: string; status: string; dueAt: string | null }>;
}

const ACTIVITY_ICON: Record<string, string> = { CALL: "📞", SMS: "💬", NOTE: "📝", AI_QUALIFIED: "✨", AI_HANDOFF: "🙋", APPOINTMENT: "📅", ESTIMATE: "📄", STATUS_CHANGED: "↔", ASSIGNED: "👤", CREATED: "＋", AUTOMATION: "⚡", SYSTEM: "•", EMAIL: "✉" };

export function LeadDetailView({ id, canWrite, canDelete }: { id: string; canWrite: boolean; canDelete: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const { data, loading, error, refetch, setData } = useApi<Detail>(`/api/v1/leads/${id}`);
  const assignees = useApi<{ assignees: Array<{ id: string; firstName: string; lastName: string }> }>("/api/v1/leads?include=assignees&pageSize=1");
  const [note, setNote] = React.useState("");
  const [editing, setEditing] = React.useState(false);
  const [apptOpen, setApptOpen] = React.useState(false);
  const [estOpen, setEstOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  async function patch(body: Record<string, unknown>) {
    try {
      const lead = await apiPatch<Lead>(`/api/v1/leads/${id}`, body);
      setData((d) => (d ? { ...d, lead } : d));
      refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update lead");
    }
  }
  async function addNote() {
    if (!note.trim()) return;
    await apiPost(`/api/v1/leads/${id}`, { note });
    setNote("");
    refetch();
    toast.success("Note added");
  }
  async function remove() {
    await apiDelete(`/api/v1/leads/${id}`);
    toast.success("Lead deleted");
    router.push("/app/leads");
  }

  if (error) return <Card className="mx-auto max-w-lg border-rose/30 p-6 text-sm text-rose">{error.message}</Card>;
  if (loading || !data) return <div className="mx-auto max-w-[1180px] space-y-4"><Skeleton className="h-8 w-56" /><div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-80 lg:col-span-2" /><Skeleton className="h-80" /></div></div>;

  const { lead, contact } = data;
  const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ") || "Unknown caller";

  return (
    <div className="mx-auto max-w-[1180px]">
      <Link href="/app/leads" className="mb-3 inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg"><ArrowLeft className="h-3.5 w-3.5" /> Leads</Link>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-[-0.02em]">{name}</h1>
            <Badge tone={statusTone(lead.status)}>{STATUS_LABELS[lead.status]}</Badge>
            {lead.isEmergency ? <Badge tone="rose">Emergency</Badge> : lead.priority !== "NORMAL" ? <Badge tone={statusTone(lead.priority)}>{lead.priority.toLowerCase()} priority</Badge> : null}
            {contact.smsOptOutAt ? <Badge tone="neutral">Opted out of SMS</Badge> : null}
          </div>
          <p className="mt-1 text-sm text-fg-muted">
            <a href={`tel:${contact.phoneE164}`} className="tnum hover:underline">{formatPhone(contact.phoneE164)}</a>
            {contact.email ? <> · <a href={`mailto:${contact.email}`} className="hover:underline">{contact.email}</a></> : null}
            {" · "}from {STATUS_LABELS[lead.source]?.toLowerCase() ?? lead.source} · {timeAgo(lead.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {data.conversation ? <Button href={`/app/conversations/${data.conversation.id}`} variant="secondary"><MessageSquare className="h-4 w-4" /> Conversation</Button> : null}
          {canWrite ? <Button variant="secondary" onClick={() => setApptOpen(true)}><CalendarPlus className="h-4 w-4" /> Appointment</Button> : null}
          {canWrite ? <Button variant="secondary" onClick={() => setEstOpen(true)}><FileText className="h-4 w-4" /> Estimate</Button> : null}
          {canWrite ? <Button onClick={() => setEditing(true)}>Edit</Button> : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="What they need" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Info label="Service" value={lead.serviceRequested} />
              <Info label="Job location" value={lead.location ?? [contact.addressLine1, contact.city, contact.state, contact.postalCode].filter(Boolean).join(", ")} />
              <Info label="Estimated value" value={lead.estimatedValueCents ? formatMoney(lead.estimatedValueCents) : null} />
              <Info label={lead.status === "WON" ? "Recovered value" : "Next follow-up"} value={lead.status === "WON" ? formatMoney(lead.recoveredValueCents ?? lead.estimatedValueCents) : lead.nextFollowUpAt ? formatDateTime(lead.nextFollowUpAt) : null} tone={lead.status === "WON" ? "signal" : undefined} />
              {lead.problemDescription ? <Info label="Problem" value={lead.problemDescription} className="sm:col-span-2" /> : null}
              {Object.entries(lead.details).filter(([k]) => k !== "proposedSlots").map(([k, v]) => (
                <Info key={k} label={k.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase())} value={v} />
              ))}
              {lead.notes ? <Info label="Notes" value={lead.notes} className="sm:col-span-2" /> : null}
              {lead.lostReason ? <Info label="Lost reason" value={lead.lostReason} className="sm:col-span-2" tone="rose" /> : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Timeline" description="Everything that happened with this customer." />
            <CardBody>
              {canWrite ? (
                <div className="mb-4 flex gap-2">
                  <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note…" onKeyDown={(e) => e.key === "Enter" && addNote()} aria-label="Add a note" />
                  <Button variant="secondary" onClick={addNote} disabled={!note.trim()}><StickyNote className="h-4 w-4" /> Note</Button>
                </div>
              ) : null}
              <ol className="relative space-y-4 border-l border-border pl-5">
                {data.activities.map((a) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-[27px] flex h-5 w-5 items-center justify-center rounded-full bg-bg-elevated text-[11px] ring-2 ring-border">{ACTIVITY_ICON[a.type] ?? "•"}</span>
                    <p className={cn("text-[13.5px]", a.type === "NOTE" && "rounded-lg border border-amber/30 bg-amber-soft/50 px-2.5 py-1.5")}>{a.summary}</p>
                    <p className="mt-0.5 text-[11.5px] text-fg-subtle">{a.actorLabel ?? "System"} · {formatDateTime(a.createdAt)}</p>
                  </li>
                ))}
                {!data.activities.length ? <li className="text-sm text-fg-muted">No activity yet.</li> : null}
              </ol>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Pipeline" />
            <CardBody className="space-y-3">
              <Field label="Status" htmlFor="ld-status">
                <Select id="ld-status" value={lead.status} disabled={!canWrite} onChange={(e) => patch({ status: e.target.value })}>
                  {Object.keys(STATUS_LABELS).filter((k) => ["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT", "WON", "LOST", "DO_NOT_CONTACT"].includes(k)).map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                </Select>
              </Field>
              <Field label="Priority" htmlFor="ld-priority">
                <Select id="ld-priority" value={lead.priority} disabled={!canWrite} onChange={(e) => patch({ priority: e.target.value })}>
                  <option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option>
                </Select>
              </Field>
              <Field label="Assigned to" htmlFor="ld-assign">
                <Select id="ld-assign" value={lead.assignedToUserId ?? ""} disabled={!canWrite} onChange={(e) => patch({ assignedToUserId: e.target.value || null })}>
                  <option value="">Unassigned</option>
                  {assignees.data?.assignees.map((a) => <option key={a.id} value={a.id}>{a.firstName} {a.lastName}</option>)}
                </Select>
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Appointments" action={canWrite ? <button onClick={() => setApptOpen(true)} className="text-[13px] font-medium text-signal-strong hover:underline">Add</button> : null} />
            <CardBody className="space-y-2">
              {data.appointments.length ? data.appointments.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-[13px]">
                  <span><span className="font-medium">{a.title}</span><span className="block text-fg-muted">{formatDateTime(a.startsAt, { weekday: "short" })}</span></span>
                  <Badge tone={statusTone(a.status)}>{STATUS_LABELS[a.status]}</Badge>
                </div>
              )) : <p className="text-sm text-fg-muted">None yet.</p>}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Estimates" action={canWrite ? <button onClick={() => setEstOpen(true)} className="text-[13px] font-medium text-signal-strong hover:underline">Add</button> : null} />
            <CardBody className="space-y-2">
              {data.estimates.length ? data.estimates.map((e) => (
                <Link key={e.id} href={`/app/estimates?focus=${e.id}`} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-[13px] hover:bg-bg-subtle">
                  <span><span className="font-medium">{e.title}</span><span className="block tnum text-fg-muted">{formatMoney(e.amountCents)}</span></span>
                  <Badge tone={statusTone(e.status)}>{STATUS_LABELS[e.status]}</Badge>
                </Link>
              )) : <p className="text-sm text-fg-muted">None yet.</p>}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Calls" />
            <CardBody className="space-y-1.5">
              {data.calls.length ? data.calls.map((c) => (
                <div key={c.id} className="flex items-center gap-2 text-[13px]">
                  <Phone className={cn("h-3.5 w-3.5", c.status === "ANSWERED" ? "text-signal" : "text-amber")} />
                  <span className="flex-1">{c.status === "ANSWERED" ? "Answered" : "Missed"}{c.durationSeconds ? ` · ${c.durationSeconds}s` : ""}</span>
                  <span className="text-fg-subtle">{timeAgo(c.startedAt)}</span>
                </div>
              )) : <p className="text-sm text-fg-muted">No calls recorded.</p>}
            </CardBody>
          </Card>

          {canDelete ? (
            <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 text-[13px] text-fg-subtle hover:text-rose"><Trash2 className="h-3.5 w-3.5" /> Delete lead</button>
          ) : null}
        </div>
      </div>

      <EditLeadDialog open={editing} onClose={() => setEditing(false)} lead={lead} contact={contact} onSaved={() => { setEditing(false); refetch(); }} />
      <NewAppointmentDialog open={apptOpen} onClose={() => setApptOpen(false)} contactId={contact.id} leadId={lead.id} defaultTitle={lead.serviceRequested ?? "Service visit"} onCreated={() => { setApptOpen(false); refetch(); }} />
      <NewEstimateDialog open={estOpen} onClose={() => setEstOpen(false)} contactId={contact.id} leadId={lead.id} defaultTitle={lead.serviceRequested ?? ""} defaultAmountCents={lead.estimatedValueCents} onCreated={() => { setEstOpen(false); refetch(); }} />
      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this lead?" description="The lead is removed from your lists. Conversation history is kept for compliance and can be purged by your retention policy." size="sm" footer={<><Button variant="ghost" onClick={() => setConfirmDelete(false)}>Keep it</Button><Button variant="danger" onClick={remove}>Delete lead</Button></>} />
    </div>
  );
}

function Info({ label, value, className, tone }: { label: string; value: string | null | undefined; className?: string; tone?: "signal" | "rose" }) {
  return (
    <div className={className}>
      <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-fg-subtle">{label}</p>
      <p className={cn("mt-0.5 text-[14px] whitespace-pre-wrap", !value && "text-fg-subtle", tone === "signal" && "font-semibold text-signal-strong", tone === "rose" && "text-rose")}>{value || "Not yet known"}</p>
    </div>
  );
}

function EditLeadDialog({ open, onClose, lead, contact, onSaved }: { open: boolean; onClose: () => void; lead: Lead; contact: Contact; onSaved: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [f, setF] = React.useState({ firstName: contact.firstName ?? "", lastName: contact.lastName ?? "", email: contact.email ?? "", serviceRequested: lead.serviceRequested ?? "", location: lead.location ?? "", estimatedValue: lead.estimatedValueCents != null ? String(lead.estimatedValueCents / 100) : "", problemDescription: lead.problemDescription ?? "", notes: lead.notes ?? "", nextFollowUpAt: lead.nextFollowUpAt ? lead.nextFollowUpAt.slice(0, 16) : "" });
  React.useEffect(() => {
    if (open) setF({ firstName: contact.firstName ?? "", lastName: contact.lastName ?? "", email: contact.email ?? "", serviceRequested: lead.serviceRequested ?? "", location: lead.location ?? "", estimatedValue: lead.estimatedValueCents != null ? String(lead.estimatedValueCents / 100) : "", problemDescription: lead.problemDescription ?? "", notes: lead.notes ?? "", nextFollowUpAt: lead.nextFollowUpAt ? lead.nextFollowUpAt.slice(0, 16) : "" });
  }, [open, lead, contact]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPatch(`/api/v1/leads/${lead.id}`, {
        serviceRequested: f.serviceRequested || null,
        location: f.location || null,
        estimatedValueCents: f.estimatedValue ? Math.round(Number(f.estimatedValue) * 100) : null,
        problemDescription: f.problemDescription || null,
        notes: f.notes || null,
        nextFollowUpAt: f.nextFollowUpAt ? new Date(f.nextFollowUpAt).toISOString() : null,
        contact: { firstName: f.firstName || null, lastName: f.lastName || null, email: f.email || null },
      });
      toast.success("Lead updated");
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Edit lead" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button form="edit-lead" type="submit" loading={busy}>Save</Button></>}>
      <form id="edit-lead" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" htmlFor="el-first"><Input id="el-first" value={f.firstName} onChange={set("firstName")} /></Field>
        <Field label="Last name" htmlFor="el-last"><Input id="el-last" value={f.lastName} onChange={set("lastName")} /></Field>
        <Field label="Email" htmlFor="el-email" className="sm:col-span-2"><Input id="el-email" type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Service" htmlFor="el-service" className="sm:col-span-2"><Input id="el-service" value={f.serviceRequested} onChange={set("serviceRequested")} /></Field>
        <Field label="Job location" htmlFor="el-loc"><Input id="el-loc" value={f.location} onChange={set("location")} /></Field>
        <Field label="Estimated value (USD)" htmlFor="el-value"><Input id="el-value" type="number" min={0} value={f.estimatedValue} onChange={set("estimatedValue")} /></Field>
        <Field label="Next follow-up" htmlFor="el-fu" className="sm:col-span-2"><Input id="el-fu" type="datetime-local" value={f.nextFollowUpAt} onChange={set("nextFollowUpAt")} /></Field>
        <Field label="Problem description" htmlFor="el-problem" className="sm:col-span-2"><Textarea id="el-problem" value={f.problemDescription} onChange={set("problemDescription")} className="min-h-[72px]" /></Field>
        <Field label="Internal notes" htmlFor="el-notes" className="sm:col-span-2"><Textarea id="el-notes" value={f.notes} onChange={set("notes")} className="min-h-[72px]" /></Field>
      </form>
    </Dialog>
  );
}
