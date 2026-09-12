"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FileText, Plus, Send } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { cn, formatDateTime, formatMoney, formatPhone, STATUS_LABELS, timeAgo } from "@/lib/utils";
import { Badge, Card, Dialog, EmptyState, Field, Input, SegmentedTabs, Select, Skeleton, statusTone, Switch, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "./page-header";

interface Est { id: string; title: string; status: string; amountCents: number; sentAt: string | null; expiresAt: string | null; followUpsSent: number; followUpSchedule: number[]; lastFollowUpAt: string | null; leadId: string | null; createdAt: string; contact: { id: string; firstName: string | null; lastName: string | null; phoneE164: string } }

export function EstimatesView({ canWrite }: { canWrite: boolean }) {
  const params = useSearchParams();
  const toast = useToast();
  const [status, setStatus] = React.useState<string>("ALL");
  const [creating, setCreating] = React.useState(false);
  const focus = params.get("focus");
  const { data, loading, refetch } = useApi<{ items: Est[]; total: number }>(`/api/v1/estimates?pageSize=100${status !== "ALL" ? `&status=${status}` : ""}`);

  async function act(id: string, fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      toast.success(ok);
      refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    }
  }
  const open = data?.items.filter((e) => ["SENT", "VIEWED"].includes(e.status)) ?? [];
  const openValue = open.reduce((s, e) => s + e.amountCents, 0);

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Estimates" description={data ? `${open.length} open estimate${open.length === 1 ? "" : "s"} worth ${formatMoney(openValue)} being followed up automatically.` : "Quotes that chase themselves."} actions={<div className="flex items-center gap-2"><SegmentedTabs ariaLabel="Status" value={status} onChange={setStatus} options={[{ value: "ALL", label: "All" }, { value: "DRAFT", label: "Draft" }, { value: "SENT", label: "Sent" }, { value: "ACCEPTED", label: "Won" }, { value: "DECLINED", label: "Lost" }]} />{canWrite ? <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New</Button> : null}</div>} />
      <Card className="overflow-hidden">
        {loading && !data ? <Skeleton className="m-4 h-64" /> : !data?.items.length ? (
          <EmptyState icon={<FileText className="h-5 w-5" />} title="No estimates yet" description="Create an estimate from a lead. Once sent, the assistant follows up on day 2, 5, 10 and 21 until the customer answers." action={canWrite ? <Button variant="secondary" onClick={() => setCreating(true)}>Create estimate</Button> : null} className="m-4" />
        ) : (
          <ul className="divide-y divide-border">
            {data.items.map((e) => {
              const nextDay = e.sentAt ? e.followUpSchedule[e.followUpsSent] : null;
              const nextAt = e.sentAt && nextDay != null ? new Date(new Date(e.sentAt).getTime() + nextDay * 86_400_000) : null;
              return (
                <li key={e.id} className={cn("flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center", focus === e.id && "bg-signal-soft/30")}>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium">{e.title} <Badge tone={statusTone(e.status)}>{STATUS_LABELS[e.status]}</Badge></p>
                    <p className="text-[12.5px] text-fg-muted">
                      {[e.contact.firstName, e.contact.lastName].filter(Boolean).join(" ") || formatPhone(e.contact.phoneE164)}
                      {e.leadId ? <> · <Link href={`/app/leads/${e.leadId}`} className="hover:underline">lead</Link></> : null}
                      {e.sentAt ? ` · sent ${timeAgo(e.sentAt)}` : ` · drafted ${timeAgo(e.createdAt)}`}
                      {e.expiresAt ? ` · expires ${formatDateTime(e.expiresAt, { hour: undefined, minute: undefined })}` : ""}
                    </p>
                    {["SENT", "VIEWED"].includes(e.status) ? <p className="mt-0.5 text-[12px] text-fg-subtle">{e.followUpsSent} of {e.followUpSchedule.length} follow-ups sent{nextAt ? ` · next ${nextAt > new Date() ? formatDateTime(nextAt, { hour: undefined, minute: undefined }) : "pending"}` : " · sequence complete"}</p> : null}
                  </div>
                  <p className="text-[16px] font-semibold tnum">{formatMoney(e.amountCents)}</p>
                  {canWrite ? (
                    <div className="flex flex-wrap gap-1.5">
                      {e.status === "DRAFT" ? <Button size="sm" onClick={() => act(e.id, () => apiPost(`/api/v1/estimates/${e.id}`), "Estimate sent — follow-ups scheduled")}><Send className="h-3.5 w-3.5" /> Send</Button> : null}
                      {["SENT", "VIEWED"].includes(e.status) ? <><Button size="sm" variant="signal" onClick={() => act(e.id, () => apiPatch(`/api/v1/estimates/${e.id}`, { status: "ACCEPTED" }), "Marked accepted — lead won")}>Accepted</Button><Button size="sm" variant="ghost" onClick={() => act(e.id, () => apiPatch(`/api/v1/estimates/${e.id}`, { status: "DECLINED", reason: "Customer declined" }), "Marked declined")}>Declined</Button></> : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <NewEstimateDialog open={creating} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); refetch(); }} />
    </div>
  );
}

export function NewEstimateDialog({ open, onClose, onCreated, contactId, leadId, defaultTitle, defaultAmountCents }: { open: boolean; onClose: () => void; onCreated: () => void; contactId?: string; leadId?: string | null; defaultTitle?: string; defaultAmountCents?: number | null }) {
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [f, setF] = React.useState({ contactId: contactId ?? "", title: defaultTitle ?? "", amount: defaultAmountCents ? String(defaultAmountCents / 100) : "", description: "", expiresIn: "14", schedule: "2,5,10,21", sendNow: true, sms: true });
  const contacts = useApi<{ items: Array<{ id: string; contact: { id: string; firstName: string | null; lastName: string | null; phoneE164: string } }> }>(!contactId && open ? "/api/v1/leads?status=ACTIVE&pageSize=100" : null);
  React.useEffect(() => {
    if (open) setF({ contactId: contactId ?? "", title: defaultTitle ?? "", amount: defaultAmountCents ? String(defaultAmountCents / 100) : "", description: "", expiresIn: "14", schedule: "2,5,10,21", sendNow: true, sms: true });
  }, [open, contactId, defaultTitle, defaultAmountCents]);
  const leadsByContact = new Map<string, string>();
  contacts.data?.items.forEach((l) => leadsByContact.set(l.contact.id, l.id));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/v1/estimates", {
        contactId: f.contactId,
        leadId: leadId ?? leadsByContact.get(f.contactId) ?? null,
        title: f.title,
        amountCents: Math.round(Number(f.amount) * 100),
        description: f.description || undefined,
        expiresAt: f.expiresIn ? new Date(Date.now() + Number(f.expiresIn) * 86_400_000).toISOString() : null,
        followUpSchedule: f.schedule.split(",").map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n)),
        sendNow: f.sendNow,
        sendSmsSummary: f.sms,
      });
      toast.success(f.sendNow ? "Estimate sent" : "Draft saved");
      onCreated();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create estimate");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="New estimate" description="The follow-up sequence stops the moment the customer replies, accepts or declines." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button form="new-est" type="submit" loading={busy}>{f.sendNow ? "Send estimate" : "Save draft"}</Button></>}>
      <form id="new-est" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {!contactId ? (
          <Field label="Customer" htmlFor="es-contact" className="sm:col-span-2">
            <Select id="es-contact" required value={f.contactId} onChange={(e) => setF({ ...f, contactId: e.target.value })}>
              <option value="">Choose a lead…</option>
              {contacts.data?.items.map((l) => <option key={l.id} value={l.contact.id}>{[l.contact.firstName, l.contact.lastName].filter(Boolean).join(" ") || formatPhone(l.contact.phoneE164)}</option>)}
            </Select>
          </Field>
        ) : null}
        <Field label="Title" htmlFor="es-title" className="sm:col-span-2"><Input id="es-title" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Water heater replacement" /></Field>
        <Field label="Amount (USD)" htmlFor="es-amount"><Input id="es-amount" type="number" min={1} step="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Valid for" htmlFor="es-exp"><Select id="es-exp" value={f.expiresIn} onChange={(e) => setF({ ...f, expiresIn: e.target.value })}><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option><option value="">No expiry</option></Select></Field>
        <Field label="Description" htmlFor="es-desc" className="sm:col-span-2"><Textarea id="es-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="min-h-[64px]" /></Field>
        <Field label="Follow-up days after sending" hint="comma separated" htmlFor="es-sched" className="sm:col-span-2"><Input id="es-sched" value={f.schedule} onChange={(e) => setF({ ...f, schedule: e.target.value })} /></Field>
        <div className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 sm:col-span-2"><span className="text-[13px]">Send now and text the customer a summary</span><Switch checked={f.sendNow} onChange={(v) => setF({ ...f, sendNow: v, sms: v })} label="Send now" /></div>
      </form>
    </Dialog>
  );
}
