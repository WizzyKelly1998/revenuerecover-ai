"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Search, Users } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPost, ApiError } from "@/lib/client/api";
import { cn, formatMoney, formatPhone, STATUS_LABELS, timeAgo } from "@/lib/utils";
import { Badge, Card, Dialog, EmptyState, Field, Input, Select, Skeleton, statusTone, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "./page-header";

interface LeadRow {
  id: string;
  status: string;
  priority: string;
  source: string;
  serviceRequested: string | null;
  location: string | null;
  estimatedValueCents: number | null;
  recoveredValueCents: number | null;
  isEmergency: boolean;
  assignedToUserId: string | null;
  lastContactAt: string | null;
  nextFollowUpAt: string | null;
  createdAt: string;
  contact: { id: string; firstName: string | null; lastName: string | null; phoneE164: string; email: string | null; smsOptOutAt: string | null };
}
interface Assignee {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
}

const STATUS_FILTERS = ["ACTIVE", "NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT", "WON", "LOST", "DO_NOT_CONTACT"];

export function LeadsView({ canWrite }: { canWrite: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = React.useState(params.get("status") ?? "ACTIVE");
  const [search, setSearch] = React.useState("");
  const [debounced, setDebounced] = React.useState("");
  const [sort, setSort] = React.useState("newest");
  const [page, setPage] = React.useState(1);
  const [creating, setCreating] = React.useState(params.get("new") === "1");
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(t);
  }, [search]);
  const q = new URLSearchParams({ status, sort, page: String(page), pageSize: "25", include: "assignees" });
  if (debounced) q.set("search", debounced);
  const { data, loading, refetch } = useApi<{ items: LeadRow[]; total: number; page: number; pageSize: number; assignees: Assignee[] }>(`/api/v1/leads?${q}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Leads" description="Every caller and texter, with what they need and where they stand." actions={canWrite ? <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New lead</Button> : null} />

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
          <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search name, phone, service…" className="pl-9" aria-label="Search leads" />
        </div>
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status filter" className="md:w-48">
          {STATUS_FILTERS.map((s) => (
            <option key={s} value={s}>
              {s === "ACTIVE" ? "All active" : STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className="md:w-44">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="value">Highest value</option>
          <option value="followup">Next follow-up</option>
        </Select>
      </div>

      <Card className="overflow-hidden">
        {loading && !data ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        ) : !data?.items.length ? (
          <EmptyState icon={<Users className="h-5 w-5" />} title={debounced ? "No leads match that search" : "No leads here yet"} description={debounced ? "Try a different name, phone number or service." : "Leads are created automatically from missed calls and inbound texts. You can also add one by hand."} action={canWrite && !debounced ? <Button variant="secondary" onClick={() => setCreating(true)}>Add a lead</Button> : null} className="m-4" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-bg-subtle/60 text-[11.5px] uppercase tracking-[0.08em] text-fg-subtle">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Lead</th>
                    <th className="px-4 py-2.5 font-medium">Service</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Source</th>
                    <th className="px-4 py-2.5 text-right font-medium">Value</th>
                    <th className="px-4 py-2.5 font-medium">Owner</th>
                    <th className="px-4 py-2.5 text-right font-medium">Last touch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.items.map((l) => {
                    const owner = data.assignees.find((a) => a.id === l.assignedToUserId);
                    return (
                      <tr key={l.id} onClick={() => router.push(`/app/leads/${l.id}`)} className="cursor-pointer transition-colors hover:bg-bg-subtle/60">
                        <td className="px-4 py-3">
                          <Link href={`/app/leads/${l.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                            {[l.contact.firstName, l.contact.lastName].filter(Boolean).join(" ") || "Unknown caller"}
                          </Link>
                          <div className="flex items-center gap-1.5 text-[12px] text-fg-muted">
                            <span className="tnum">{formatPhone(l.contact.phoneE164)}</span>
                            {l.isEmergency ? <Badge tone="rose">Emergency</Badge> : l.priority === "HIGH" || l.priority === "URGENT" ? <Badge tone="amber">{l.priority.toLowerCase()}</Badge> : null}
                            {l.contact.smsOptOutAt ? <Badge tone="neutral">Opted out</Badge> : null}
                          </div>
                        </td>
                        <td className="max-w-[220px] truncate px-4 py-3 text-fg-muted">{l.serviceRequested ?? "—"}</td>
                        <td className="px-4 py-3">
                          <Badge tone={statusTone(l.status)}>{STATUS_LABELS[l.status]}</Badge>
                        </td>
                        <td className="px-4 py-3 text-fg-muted">{STATUS_LABELS[l.source] ?? l.source}</td>
                        <td className="px-4 py-3 text-right tnum">{l.status === "WON" && l.recoveredValueCents != null ? <span className="font-medium text-signal-strong">{formatMoney(l.recoveredValueCents)}</span> : l.estimatedValueCents ? formatMoney(l.estimatedValueCents) : <span className="text-fg-subtle">—</span>}</td>
                        <td className="px-4 py-3 text-fg-muted">{owner ? `${owner.firstName} ${owner.lastName[0] ?? ""}.` : <span className="text-fg-subtle">Unassigned</span>}</td>
                        <td className="px-4 py-3 text-right text-[12.5px] text-fg-subtle">{timeAgo(l.lastContactAt ?? l.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[12.5px] text-fg-muted">
              <span>
                {data.total} lead{data.total === 1 ? "" : "s"}
              </span>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <span className="px-2 tnum">
                  {page} / {pages}
                </span>
                <Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <NewLeadDialog open={creating} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); refetch(); router.push(`/app/leads/${id}`); }} assignees={data?.assignees ?? []} />
    </div>
  );
}

export function NewLeadDialog({ open, onClose, onCreated, assignees }: { open: boolean; onClose: () => void; onCreated: (id: string) => void; assignees: Assignee[] }) {
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [form, setForm] = React.useState({ firstName: "", lastName: "", phone: "", email: "", serviceRequested: "", location: "", estimatedValue: "", priority: "NORMAL", assignedToUserId: "", notes: "", source: "MANUAL" });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const res = await apiPost<{ lead: { id: string } }>("/api/v1/leads", {
        phone: form.phone,
        firstName: form.firstName || undefined,
        lastName: form.lastName || undefined,
        email: form.email || undefined,
        serviceRequested: form.serviceRequested || undefined,
        location: form.location || undefined,
        estimatedValueCents: form.estimatedValue ? Math.round(Number(form.estimatedValue) * 100) : undefined,
        priority: form.priority,
        assignedToUserId: form.assignedToUserId || undefined,
        notes: form.notes || undefined,
        source: form.source,
        consentSource: "manual_entry",
      });
      toast.success("Lead created");
      onCreated(res.lead.id);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        toast.error(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="New lead" description="Add someone who reached you outside the system." footer={<><Button variant="ghost" onClick={onClose} type="button">Cancel</Button><Button form="new-lead" type="submit" loading={busy}>Create lead</Button></>}>
      <form id="new-lead" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" htmlFor="nl-first"><Input id="nl-first" value={form.firstName} onChange={set("firstName")} autoFocus /></Field>
        <Field label="Last name" htmlFor="nl-last"><Input id="nl-last" value={form.lastName} onChange={set("lastName")} /></Field>
        <Field label="Mobile phone" htmlFor="nl-phone" error={errors.phone?.[0]}><Input id="nl-phone" type="tel" required value={form.phone} onChange={set("phone")} placeholder="(512) 555-0142" aria-invalid={Boolean(errors.phone)} /></Field>
        <Field label="Email" hint="optional" htmlFor="nl-email" error={errors.email?.[0]}><Input id="nl-email" type="email" value={form.email} onChange={set("email")} /></Field>
        <Field label="Service requested" htmlFor="nl-service" className="sm:col-span-2"><Input id="nl-service" value={form.serviceRequested} onChange={set("serviceRequested")} placeholder="AC not cooling, water heater replacement…" /></Field>
        <Field label="Job address / area" htmlFor="nl-loc"><Input id="nl-loc" value={form.location} onChange={set("location")} /></Field>
        <Field label="Estimated value" hint="USD" htmlFor="nl-value"><Input id="nl-value" type="number" min={0} step={1} value={form.estimatedValue} onChange={set("estimatedValue")} placeholder="450" /></Field>
        <Field label="Priority" htmlFor="nl-priority"><Select id="nl-priority" value={form.priority} onChange={set("priority")}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></Select></Field>
        <Field label="Source" htmlFor="nl-source"><Select id="nl-source" value={form.source} onChange={set("source")}><option value="MANUAL">Manual</option><option value="WEB_FORM">Web form</option><option value="REFERRAL">Referral</option><option value="OTHER">Other</option></Select></Field>
        <Field label="Assign to" htmlFor="nl-assign" className="sm:col-span-2"><Select id="nl-assign" value={form.assignedToUserId} onChange={set("assignedToUserId")}><option value="">Unassigned</option>{assignees.map((a) => <option key={a.id} value={a.id}>{a.firstName} {a.lastName}</option>)}</Select></Field>
        <Field label="Notes" htmlFor="nl-notes" className="sm:col-span-2"><Textarea id="nl-notes" value={form.notes} onChange={set("notes")} className="min-h-[72px]" /></Field>
      </form>
    </Dialog>
  );
}

export { cn };
