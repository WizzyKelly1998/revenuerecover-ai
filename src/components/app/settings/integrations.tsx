"use client";

import * as React from "react";
import { Copy, KeyRound, Plug, Trash2, Webhook } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiDelete, apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, Field, Input, Switch } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { IntegrationsOverview } from "./phone";

const EVENTS = ["lead.created", "lead.qualified", "lead.status_changed", "conversation.needs_human", "appointment.requested", "appointment.confirmed", "estimate.accepted", "call.missed"];

export function IntegrationsSettings({ canManage, canKeys }: { canManage: boolean; canKeys: boolean }) {
  const toast = useToast();
  const { data, refetch } = useApi<IntegrationsOverview>("/api/v1/integrations");
  const [hookOpen, setHookOpen] = React.useState(false);
  const [hook, setHook] = React.useState({ name: "", url: "", events: ["lead.created", "lead.qualified"] as string[] });
  const [secret, setSecret] = React.useState<{ label: string; value: string } | null>(null);
  const [keyOpen, setKeyOpen] = React.useState(false);
  const [keyName, setKeyName] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function createHook(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await apiPost<{ secret: string }>("/api/v1/integrations/webhooks", hook);
      setHookOpen(false);
      setSecret({ label: "Webhook signing secret", value: r.secret });
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create webhook");
    } finally {
      setBusy(false);
    }
  }
  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await apiPost<{ plaintext: string }>("/api/v1/integrations/api-keys", { name: keyName });
      setKeyOpen(false);
      setKeyName("");
      setSecret({ label: "API key", value: r.plaintext });
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create key");
    } finally {
      setBusy(false);
    }
  }
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast.success("Copied"));
  const platform = data?.platform;

  return (
    <>
      <Card>
        <CardHeader title="Platform services" description="What is configured on this deployment. Credentials are set by the operator in the server environment and never shown here." />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          {platform ? [
            { name: "SMS & voice", value: platform.messaging.demoMode ? "Simulated (demo)" : platform.messaging.provider === "twilio" && platform.messaging.configured ? "Twilio" : "Simulated — Twilio not configured", ok: platform.messaging.demoMode || (platform.messaging.provider === "twilio" && platform.messaging.configured) },
            { name: "Assistant model", value: platform.ai.provider === "anthropic" && platform.ai.configured ? `Claude (${platform.ai.model})` : "Simulated — Anthropic not configured", ok: platform.ai.provider === "anthropic" && platform.ai.configured },
            { name: "Email", value: platform.email.provider === "console" ? "Console (development)" : `${platform.email.provider}${platform.email.configured ? "" : " — missing credentials"}`, ok: platform.email.provider !== "console" && platform.email.configured },
            { name: "Billing", value: platform.billing.configured ? "Stripe" : "Stripe not configured", ok: platform.billing.configured },
          ].map((s) => (
            <div key={s.name} className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-[13px]"><span className="font-medium">{s.name}</span><Badge tone={s.ok ? "signal" : "amber"} dot>{s.value}</Badge></div>
          )) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Connectors" description="Field-service platforms need partner credentials we do not ship. Use webhooks and the API to connect through Zapier or Make today." />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          {data?.availableConnectors.map((c) => (
            <div key={c.key} className="rounded-xl border border-border p-3">
              <div className="flex items-center justify-between"><p className="flex items-center gap-2 text-[13.5px] font-medium"><Plug className="h-4 w-4 text-fg-subtle" /> {c.name}</p><Badge tone={c.status === "AVAILABLE" ? "signal" : "neutral"}>{c.status === "AVAILABLE" ? "Available" : "Not yet available"}</Badge></div>
              <p className="mt-1 text-[12.5px] text-fg-muted">{c.note}</p>
            </div>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Outbound webhooks" description="We POST signed JSON to your URL when events happen. Verify the x-rr-signature header with the secret shown once at creation." action={canManage ? <Button size="sm" onClick={() => setHookOpen(true)}><Webhook className="h-4 w-4" /> Add webhook</Button> : null} />
        <CardBody>
          {!data?.integrations.length ? <p className="text-sm text-fg-muted">No webhooks yet.</p> : (
            <ul className="divide-y divide-border">
              {data.integrations.map((h) => (
                <li key={h.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium">{h.name} <Badge tone={h.status === "ACTIVE" ? "signal" : h.status === "ERROR" ? "rose" : "neutral"}>{h.status.toLowerCase()}</Badge></p>
                    <p className="truncate text-[12.5px] text-fg-muted">{String(h.config.url)} · {(h.config.events as string[])?.join(", ")}</p>
                    {h.lastError ? <p className="text-[12px] text-rose">Last error: {h.lastError}</p> : h.lastSuccessAt ? <p className="text-[12px] text-fg-subtle">Last delivered {timeAgo(h.lastSuccessAt)}</p> : null}
                  </div>
                  {canManage ? <div className="flex items-center gap-2"><Switch checked={h.status === "ACTIVE"} onChange={(v) => apiPatch(`/api/v1/integrations/webhooks/${h.id}`, { status: v ? "ACTIVE" : "DISABLED" }).then(refetch)} label="Enabled" /><Button size="icon" variant="ghost" onClick={() => apiDelete(`/api/v1/integrations/webhooks/${h.id}`).then(refetch)} aria-label="Delete webhook"><Trash2 className="h-4 w-4" /></Button></div> : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="API keys" description="Create leads and read data from your own systems. Keys are shown once. Docs: /docs/API.md in the repository." action={canKeys ? <Button size="sm" onClick={() => setKeyOpen(true)}><KeyRound className="h-4 w-4" /> New key</Button> : null} />
        <CardBody>
          {!data?.apiKeys.length ? <p className="text-sm text-fg-muted">No API keys.</p> : (
            <ul className="divide-y divide-border">
              {data.apiKeys.map((k) => (
                <li key={k.id} className="flex items-center gap-3 py-2 text-[13px]">
                  <span className="font-medium">{k.name}</span>
                  <code className="rounded bg-bg-subtle px-1.5 font-mono text-[12px]">{k.prefix}…</code>
                  <span className="flex-1 text-fg-subtle">created {formatDateTime(k.createdAt, { hour: undefined, minute: undefined })}{k.lastUsedAt ? ` · used ${timeAgo(k.lastUsedAt)}` : " · never used"}</span>
                  {k.revokedAt ? <Badge tone="rose">revoked</Badge> : canKeys ? <Button size="sm" variant="ghost" onClick={() => apiDelete(`/api/v1/integrations/api-keys/${k.id}`).then(refetch)}>Revoke</Button> : null}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 rounded-xl bg-bg-subtle p-3 font-mono text-[12px] text-fg-muted">
            curl -X POST {typeof window !== "undefined" ? window.location.origin : ""}/api/v1/leads \<br />&nbsp;&nbsp;-H &quot;Authorization: Bearer rr_live_…&quot; -H &quot;Content-Type: application/json&quot; \<br />&nbsp;&nbsp;-d &apos;{`{"phone":"+15125550142","firstName":"Ana","serviceRequested":"AC repair"}`}&apos;
          </div>
        </CardBody>
      </Card>

      <Dialog open={hookOpen} onClose={() => setHookOpen(false)} title="Add outbound webhook" footer={<><Button variant="ghost" onClick={() => setHookOpen(false)}>Cancel</Button><Button form="hook-form" type="submit" loading={busy}>Create</Button></>}>
        <form id="hook-form" onSubmit={createHook} className="space-y-4">
          <Field label="Name" htmlFor="wh-name"><Input id="wh-name" required value={hook.name} onChange={(e) => setHook({ ...hook, name: e.target.value })} placeholder="Zapier" /></Field>
          <Field label="HTTPS endpoint" htmlFor="wh-url"><Input id="wh-url" type="url" required value={hook.url} onChange={(e) => setHook({ ...hook, url: e.target.value })} placeholder="https://hooks.zapier.com/…" /></Field>
          <fieldset><legend className="mb-1.5 text-[13px] font-medium">Events</legend><div className="grid grid-cols-2 gap-1.5">{EVENTS.map((ev) => <label key={ev} className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={hook.events.includes(ev)} onChange={(e) => setHook({ ...hook, events: e.target.checked ? [...hook.events, ev] : hook.events.filter((x) => x !== ev) })} className="accent-[var(--signal)]" />{ev}</label>)}</div></fieldset>
        </form>
      </Dialog>
      <Dialog open={keyOpen} onClose={() => setKeyOpen(false)} title="New API key" size="sm" footer={<><Button variant="ghost" onClick={() => setKeyOpen(false)}>Cancel</Button><Button form="key-form" type="submit" loading={busy}>Create key</Button></>}>
        <form id="key-form" onSubmit={createKey}><Field label="Name" hint="what it is for" htmlFor="key-name"><Input id="key-name" required value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Website form" autoFocus /></Field></form>
      </Dialog>
      <Dialog open={Boolean(secret)} onClose={() => setSecret(null)} title={`Your ${secret?.label.toLowerCase()}`} description="Copy it now. For your security it is stored hashed and cannot be shown again." size="sm" footer={<Button onClick={() => setSecret(null)}>Done</Button>}>
        <div className="flex items-center gap-2 rounded-xl bg-bg-subtle p-3"><code className="flex-1 break-all font-mono text-[13px]">{secret?.value}</code><Button size="icon" variant="ghost" onClick={() => secret && copy(secret.value)} aria-label="Copy"><Copy className="h-4 w-4" /></Button></div>
      </Dialog>
    </>
  );
}
