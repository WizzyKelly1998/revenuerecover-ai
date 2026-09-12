"use client";

import * as React from "react";
import { Plus, RotateCcw, Trash2, Workflow, Zap } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiDelete, apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, EmptyState, Field, Input, Select, Skeleton, Switch, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "./page-header";

type Action = Record<string, unknown> & { type: string };
interface Automation { id: string; name: string; description: string | null; trigger: string; conditions: Record<string, unknown>; actions: Action[]; enabled: boolean; isSystem: boolean; runCount: number; lastRunAt: string | null }
interface Execution { id: string; automationId: string; triggerKey: string; status: string; log: Array<{ at: string; step: string; ok: boolean; detail?: string }>; startedAt: string; error: string | null }

const TRIGGERS: Record<string, string> = { MISSED_CALL: "Missed call", NEW_LEAD: "New lead", INBOUND_SMS: "Inbound text", NO_RESPONSE: "No response", ESTIMATE_SENT: "Estimate sent", ESTIMATE_NOT_ACCEPTED: "Estimate expired", APPOINTMENT_CREATED: "Appointment confirmed", APPOINTMENT_MISSED: "Appointment missed" };
const ACTIONS: Record<string, string> = { SEND_SMS: "Send a text", SEND_EMAIL: "Send an email", NOTIFY_USER: "Notify team", ASSIGN_LEAD: "Assign lead", CREATE_TASK: "Create task", SCHEDULE_FOLLOWUP: "Follow-up sequence", PAUSE_AI: "Pause assistant", START_AI: "Start assistant", ESCALATE: "Escalate to a person" };

function describe(a: Action): string {
  switch (a.type) {
    case "SEND_SMS": return `Text: “${String(a.template).slice(0, 80)}${String(a.template).length > 80 ? "…" : ""}”${a.delayMinutes ? ` after ${a.delayMinutes} min` : ""}`;
    case "SCHEDULE_FOLLOWUP": return `Follow up on day ${(a.days as number[]).join(", ")}${a.cancelOnReply ? " (stops when they reply)" : ""}`;
    case "NOTIFY_USER": return `Notify ${(a.roles as string[] | undefined)?.map((r) => r.toLowerCase()).join(", ") ?? "a teammate"}: “${String(a.message).slice(0, 60)}”`;
    case "CREATE_TASK": return `Task: ${a.title}`;
    case "ESCALATE": return `Escalate: ${a.reason}`;
    case "SEND_EMAIL": return `Email: ${a.subject}`;
    default: return ACTIONS[a.type] ?? a.type;
  }
}

export function AutomationsView({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const { data, loading, refetch } = useApi<{ automations: Automation[]; executions: Execution[] }>("/api/v1/automations?include=executions");
  const [editing, setEditing] = React.useState<Automation | "new" | null>(null);
  const [confirm, setConfirm] = React.useState<Automation | null>(null);

  async function toggle(a: Automation) {
    try {
      await apiPatch(`/api/v1/automations/${a.id}`, { enabled: !a.enabled });
      refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    }
  }
  async function remove(a: Automation) {
    await apiDelete(`/api/v1/automations/${a.id}`);
    setConfirm(null);
    toast.success("Automation deleted");
    refetch();
  }
  async function restore() {
    const r = await apiPost<{ restored: number }>("/api/v1/automations", { restoreDefaults: true });
    toast.success(r.restored ? `${r.restored} default automation${r.restored === 1 ? "" : "s"} restored` : "All defaults already present");
    refetch();
  }

  return (
    <div className="mx-auto max-w-[1180px]">
      <PageHeader title="Automations" description="Rules that fire when something happens. Each runs exactly once per event, with a log you can read." actions={canManage ? <><Button variant="secondary" onClick={restore}><RotateCcw className="h-4 w-4" /> Restore defaults</Button><Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> New rule</Button></> : null} />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />) : !data?.automations.length ? <EmptyState icon={<Workflow className="h-5 w-5" />} title="No automations" description="Restore the defaults to get missed-call text-back, estimate follow-ups and appointment confirmations." action={canManage ? <Button variant="secondary" onClick={restore}>Restore defaults</Button> : null} /> : data.automations.map((a) => (
            <Card key={a.id} className={cn("p-4 transition-opacity", !a.enabled && "opacity-70")}>
              <div className="flex items-start gap-3">
                <span className={cn("mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", a.enabled ? "bg-signal-soft text-signal-strong" : "bg-bg-subtle text-fg-subtle")}><Zap className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-semibold">{a.name}</h3>
                    <Badge tone="blue">When: {TRIGGERS[a.trigger] ?? a.trigger}</Badge>
                    {a.isSystem ? <Badge tone="neutral">Default</Badge> : null}
                  </div>
                  {a.description ? <p className="mt-0.5 text-[13px] text-fg-muted">{a.description}</p> : null}
                  <ol className="mt-2 space-y-1">
                    {a.actions.map((act, i) => <li key={i} className="flex gap-2 text-[13px]"><span className="w-4 shrink-0 text-right tnum text-fg-subtle">{i + 1}.</span><span><span className="font-medium">{ACTIONS[act.type] ?? act.type}</span> <span className="text-fg-muted">— {describe(act)}</span></span></li>)}
                  </ol>
                  <p className="mt-2 text-[12px] text-fg-subtle">Ran {a.runCount} time{a.runCount === 1 ? "" : "s"}{a.lastRunAt ? ` · last ${timeAgo(a.lastRunAt)}` : ""}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <Switch checked={a.enabled} onChange={() => toggle(a)} disabled={!canManage} label={`Enable ${a.name}`} />
                  {canManage ? <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setEditing(a)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => setConfirm(a)} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></Button></div> : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
        <Card className="self-start">
          <CardHeader title="Recent runs" description="Execution log with each step." />
          <CardBody className="max-h-[70vh] space-y-2 overflow-y-auto scrollbar-thin">
            {loading && !data ? <Skeleton className="h-40" /> : !data?.executions.length ? <p className="text-sm text-fg-muted">No runs yet.</p> : data.executions.slice(0, 40).map((x) => {
              const auto = data.automations.find((a) => a.id === x.automationId);
              return (
                <details key={x.id} className="rounded-lg border border-border px-3 py-2 text-[13px]">
                  <summary className="flex cursor-pointer items-center justify-between gap-2">
                    <span className="truncate font-medium">{auto?.name ?? "Deleted rule"}</span>
                    <Badge tone={x.status === "COMPLETED" ? "signal" : x.status === "FAILED" ? "rose" : "neutral"}>{x.status.toLowerCase()}</Badge>
                  </summary>
                  <p className="mt-1 text-[11.5px] text-fg-subtle">{formatDateTime(x.startedAt)} · {x.triggerKey}</p>
                  <ul className="mt-1.5 space-y-0.5">
                    {x.log.map((l, i) => <li key={i} className={cn("text-[12px]", l.ok ? "text-fg-muted" : "text-rose")}>{l.ok ? "✓" : "✗"} {l.step}{l.detail ? ` — ${l.detail}` : ""}</li>)}
                  </ul>
                </details>
              );
            })}
          </CardBody>
        </Card>
      </div>
      <AutomationEditor open={editing !== null} initial={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refetch(); }} />
      <Dialog open={Boolean(confirm)} onClose={() => setConfirm(null)} title="Delete this automation?" size="sm" footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>Keep it</Button><Button variant="danger" onClick={() => confirm && remove(confirm)}>Delete</Button></>}>
        <p className="text-sm text-fg-muted">{confirm?.name} will stop running. Existing follow-up sequences already scheduled will still complete.</p>
      </Dialog>
    </div>
  );
}

function AutomationEditor({ open, initial, onClose, onSaved }: { open: boolean; initial: Automation | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [f, setF] = React.useState({ name: "", description: "", trigger: "MISSED_CALL", enabled: true, onlyOutsideBusinessHours: false, actions: [] as Action[] });
  React.useEffect(() => {
    if (!open) return;
    setF(initial ? { name: initial.name, description: initial.description ?? "", trigger: initial.trigger, enabled: initial.enabled, onlyOutsideBusinessHours: Boolean(initial.conditions.onlyOutsideBusinessHours), actions: initial.actions } : { name: "", description: "", trigger: "MISSED_CALL", enabled: true, onlyOutsideBusinessHours: false, actions: [{ type: "SEND_SMS", template: "Hi{{#firstName}} {{firstName}}{{/firstName}}, this is {{businessName}}. Sorry we missed you — how can we help?" }] });
  }, [open, initial]);

  const update = (i: number, patch: Record<string, unknown>) => setF((s) => ({ ...s, actions: s.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) }));
  const addAction = (type: string) => {
    const base: Record<string, Action> = { SEND_SMS: { type, template: "" }, SCHEDULE_FOLLOWUP: { type, days: [2, 5, 10], template: "", cancelOnReply: true }, NOTIFY_USER: { type, roles: ["OWNER", "ADMIN", "MANAGER"], message: "" }, CREATE_TASK: { type, title: "", dueInHours: 24 }, ESCALATE: { type, reason: "" }, PAUSE_AI: { type }, START_AI: { type }, SEND_EMAIL: { type, subject: "", template: "" } };
    setF((s) => ({ ...s, actions: [...s.actions, base[type] ?? { type }] }));
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { name: f.name, description: f.description || null, trigger: f.trigger, enabled: f.enabled, conditions: { onlyOutsideBusinessHours: f.onlyOutsideBusinessHours || undefined }, actions: f.actions };
      if (initial) await apiPatch(`/api/v1/automations/${initial.id}`, body);
      else await apiPost("/api/v1/automations", body);
      toast.success("Automation saved");
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save", err instanceof ApiError ? Object.values(err.fieldErrors).flat().join(" ") : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={initial ? "Edit automation" : "New automation"} size="lg" description="Variables: {{firstName}} {{lastName}} {{businessName}} {{serviceRequested}} {{estimateTitle}} {{estimateAmount}} {{appointmentTime}}" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button form="auto-form" type="submit" loading={busy}>Save</Button></>}>
      <form id="auto-form" onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="au-name"><Input id="au-name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="When" htmlFor="au-trigger"><Select id="au-trigger" value={f.trigger} onChange={(e) => setF({ ...f, trigger: e.target.value })}>{Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Description" htmlFor="au-desc" className="sm:col-span-2"><Input id="au-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5"><span className="text-[13px]">Only run outside business hours</span><Switch checked={f.onlyOutsideBusinessHours} onChange={(v) => setF({ ...f, onlyOutsideBusinessHours: v })} label="Only outside hours" /></div>
        <div className="space-y-3">
          <p className="text-[13px] font-semibold">Then</p>
          {f.actions.map((a, i) => (
            <div key={i} className="rounded-xl border border-border p-3">
              <div className="mb-2 flex items-center justify-between"><Badge tone="blue">{i + 1}. {ACTIONS[a.type] ?? a.type}</Badge><button type="button" onClick={() => setF((s) => ({ ...s, actions: s.actions.filter((_, j) => j !== i) }))} className="text-[12px] text-fg-subtle hover:text-rose">Remove</button></div>
              {a.type === "SEND_SMS" || a.type === "SCHEDULE_FOLLOWUP" ? <Textarea value={String(a.template ?? "")} onChange={(e) => update(i, { template: e.target.value })} placeholder="Message text" className="min-h-[64px]" required /> : null}
              {a.type === "SEND_SMS" ? <div className="mt-2"><Field label="Delay (minutes)" htmlFor={`d-${i}`}><Input id={`d-${i}`} type="number" min={0} value={String(a.delayMinutes ?? 0)} onChange={(e) => update(i, { delayMinutes: Number(e.target.value) })} /></Field></div> : null}
              {a.type === "SCHEDULE_FOLLOWUP" ? <div className="mt-2 grid gap-3 sm:grid-cols-2"><Field label="Days after event" hint="comma separated" htmlFor={`days-${i}`}><Input id={`days-${i}`} value={(a.days as number[]).join(", ")} onChange={(e) => update(i, { days: e.target.value.split(",").map((x) => Number(x.trim())).filter((n) => !Number.isNaN(n)) })} /></Field><div className="flex items-end justify-between rounded-lg border border-border px-3 py-2"><span className="text-[13px]">Stop when they reply</span><Switch checked={Boolean(a.cancelOnReply)} onChange={(v) => update(i, { cancelOnReply: v })} label="Cancel on reply" /></div></div> : null}
              {a.type === "NOTIFY_USER" ? <Input value={String(a.message ?? "")} onChange={(e) => update(i, { message: e.target.value })} placeholder="Notification text" required /> : null}
              {a.type === "CREATE_TASK" ? <Input value={String(a.title ?? "")} onChange={(e) => update(i, { title: e.target.value })} placeholder="Task title" required /> : null}
              {a.type === "ESCALATE" ? <Input value={String(a.reason ?? "")} onChange={(e) => update(i, { reason: e.target.value })} placeholder="Reason shown to the team" required /> : null}
              {a.type === "SEND_EMAIL" ? <div className="space-y-2"><Input value={String(a.subject ?? "")} onChange={(e) => update(i, { subject: e.target.value })} placeholder="Subject" required /><Textarea value={String(a.template ?? "")} onChange={(e) => update(i, { template: e.target.value })} placeholder="Email body" required /></div> : null}
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(ACTIONS).map(([k, v]) => <button key={k} type="button" onClick={() => addAction(k)} className="rounded-full border border-border px-2.5 py-1 text-[12px] hover:border-border-strong hover:bg-bg-subtle">+ {v}</button>)}
          </div>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5"><span className="text-[13px]">Enabled</span><Switch checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Enabled" /></div>
      </form>
    </Dialog>
  );
}
