"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Phone, PhoneForwarded, Trash2 } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiDelete, apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { cn, formatPhone } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, EmptyState, Field, Input, Select, Skeleton, Switch } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export interface IntegrationsOverview {
  platform: { messaging: { provider: string; configured: boolean; demoMode: boolean }; ai: { provider: string; configured: boolean; model: string }; email: { provider: string; configured: boolean }; billing: { configured: boolean } };
  phoneNumbers: Array<{ id: string; e164: string; friendlyName: string | null; provider: string; status: string; forwardingPhone: string | null; ringTimeoutSeconds: number; smsEnabled: boolean; voiceEnabled: boolean; a2pStatus: string | null }>;
  integrations: Array<{ id: string; kind: string; name: string; status: string; config: Record<string, unknown>; secretLast4: string | null; lastError: string | null; lastSuccessAt: string | null; createdAt: string }>;
  apiKeys: Array<{ id: string; name: string; prefix: string; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }>;
  availableConnectors: Array<{ key: string; name: string; status: string; note: string }>;
}

export function PhoneSettings({ canManage, embedded, onConnected }: { canManage: boolean; embedded?: boolean; onConnected?: () => void }) {
  const toast = useToast();
  const { data, loading, refetch } = useApi<IntegrationsOverview>("/api/v1/integrations");
  const provider = useApi<{ configured: boolean; numbers: Array<{ e164: string; sid: string; friendlyName: string; smsEnabled: boolean; voiceEnabled: boolean; claimedByOther: boolean }> }>(canManage ? "/api/v1/integrations/phone-numbers" : null);
  const [connecting, setConnecting] = React.useState(false);
  const [f, setF] = React.useState({ e164: "", forwardingPhone: "", friendlyName: "Main line", ringTimeoutSeconds: 20 });
  const [busy, setBusy] = React.useState(false);
  const [releasing, setReleasing] = React.useState<string | null>(null);
  const live = data?.platform.messaging.configured && data.platform.messaging.provider === "twilio" && !data.platform.messaging.demoMode;

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/v1/integrations/phone-numbers", f);
      toast.success("Number connected", live ? "Twilio webhooks were configured automatically." : "Simulated number — real messages need Twilio credentials.");
      setConnecting(false);
      refetch();
      onConnected?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not connect number");
    } finally {
      setBusy(false);
    }
  }
  async function patch(id: string, body: Record<string, unknown>) {
    try {
      await apiPatch(`/api/v1/integrations/phone-numbers/${id}`, body);
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update");
    }
  }
  async function simulate(n: { e164: string }) {
    try {
      await apiPost("/api/v1/integrations/simulate", { kind: "call", from: "+15125550142", to: n.e164 });
      toast.success("Simulated missed call injected", "Watch Conversations: the text-back and assistant reply arrive within seconds.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not simulate");
    }
  }
  async function release(id: string) {
    await apiDelete(`/api/v1/integrations/phone-numbers/${id}`);
    setReleasing(null);
    toast.success("Number disconnected");
    refetch();
  }

  return (
    <>
      {!embedded ? (
        <Card className={live ? "border-signal/30" : "border-amber/30"}>
          <CardBody className="flex items-start gap-3 pt-5">
            {live ? <CheckCircle2 className="mt-0.5 h-5 w-5 text-signal" /> : <AlertTriangle className="mt-0.5 h-5 w-5 text-amber" />}
            <div className="text-[13.5px]">
              {data?.platform.messaging.demoMode ? <><p className="font-semibold">Demo workspace — messaging is simulated</p><p className="text-fg-muted">Nothing here can reach a real phone. Create a real business to connect a number.</p></> : live ? <><p className="font-semibold">Twilio is connected</p><p className="text-fg-muted">Numbers you connect below forward calls to your phone and text back on a miss.</p></> : <><p className="font-semibold">Messaging provider not configured</p><p className="text-fg-muted">Add Twilio credentials on the server (see docs/TWILIO.md). Until then, numbers run in simulated mode: the full flow works in the dashboard, but no real SMS or calls move.</p></>}
            </div>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Business numbers" description="Callers dial this number. It rings your phone first; if nobody answers, the assistant texts them." action={canManage ? <Button size="sm" onClick={() => setConnecting(true)}><Phone className="h-4 w-4" /> Connect a number</Button> : null} />
        <CardBody>
          {loading && !data ? <Skeleton className="h-24" /> : !data?.phoneNumbers.length ? <EmptyState icon={<PhoneForwarded className="h-5 w-5" />} title="No number connected" description={live ? "Pick a number from your Twilio account and tell us where to forward calls." : "Connect a number to see the whole missed-call flow."} action={canManage ? <Button variant="secondary" onClick={() => setConnecting(true)}>Connect a number</Button> : null} /> : (
            <ul className="space-y-3">
              {data.phoneNumbers.map((n) => (
                <li key={n.id} className="rounded-xl border border-border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-semibold tnum">{formatPhone(n.e164)}</p>
                    <span className="text-[13px] text-fg-muted">{n.friendlyName}</span>
                    <Badge tone={n.status === "ACTIVE" ? "signal" : "amber"}>{n.status.toLowerCase().replace("_", " ")}</Badge>
                    <Badge tone={n.provider === "TWILIO" ? "blue" : "violet"}>{n.provider === "TWILIO" ? "Twilio" : "Simulated"}</Badge>
                    {n.provider === "TWILIO" && !n.a2pStatus ? <Badge tone="amber">A2P 10DLC: verify registration</Badge> : null}
                    {canManage && n.provider === "SIMULATED" ? <Button size="sm" variant="secondary" className="ml-auto" onClick={() => simulate(n)}>Test the flow</Button> : null}
                    {canManage ? <button onClick={() => setReleasing(n.id)} className={cn("text-fg-subtle hover:text-rose", n.provider !== "SIMULATED" && "ml-auto")} aria-label="Disconnect number"><Trash2 className="h-4 w-4" /></button> : null}
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <Field label="Forward calls to" htmlFor={`fw-${n.id}`}><Input id={`fw-${n.id}`} type="tel" defaultValue={n.forwardingPhone ?? ""} onBlur={(e) => e.target.value !== (n.forwardingPhone ?? "") && patch(n.id, { forwardingPhone: e.target.value })} disabled={!canManage} /></Field>
                    <Field label="Ring before text-back" htmlFor={`rt-${n.id}`}><Select id={`rt-${n.id}`} value={n.ringTimeoutSeconds} onChange={(e) => patch(n.id, { ringTimeoutSeconds: Number(e.target.value) })} disabled={!canManage}>{[15, 20, 25, 30, 40, 50, 60].map((s) => <option key={s} value={s}>{s} seconds</option>)}</Select></Field>
                    <div className="flex items-end gap-4 pb-2 text-[13px]"><label className="flex items-center gap-2"><Switch checked={n.voiceEnabled} onChange={(v) => patch(n.id, { voiceEnabled: v })} disabled={!canManage} label="Voice" />Voice</label><label className="flex items-center gap-2"><Switch checked={n.smsEnabled} onChange={(v) => patch(n.id, { smsEnabled: v })} disabled={!canManage} label="SMS" />SMS</label></div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Dialog open={connecting} onClose={() => setConnecting(false)} title="Connect a business number" description={live ? "Numbers come from your Twilio account. Buy one in the Twilio console first if the list is empty." : "Simulated mode: any U.S. number works for testing the flow."} footer={<><Button variant="ghost" onClick={() => setConnecting(false)}>Cancel</Button><Button form="connect-number" type="submit" loading={busy}>Connect</Button></>}>
        <form id="connect-number" onSubmit={connect} className="space-y-4">
          {live && provider.data?.numbers.length ? (
            <Field label="Twilio number" htmlFor="cn-pick"><Select id="cn-pick" value={f.e164} onChange={(e) => setF({ ...f, e164: e.target.value })} required><option value="">Choose…</option>{provider.data.numbers.map((n) => <option key={n.sid} value={n.e164} disabled={n.claimedByOther}>{formatPhone(n.e164)} · {n.friendlyName}{n.claimedByOther ? " (in use)" : ""}</option>)}</Select></Field>
          ) : (
            <Field label="Business number" htmlFor="cn-e164" hint={live ? "must exist in Twilio" : "any U.S. number in simulated mode"}><Input id="cn-e164" type="tel" required value={f.e164} onChange={(e) => setF({ ...f, e164: e.target.value })} placeholder="(512) 555-0100" /></Field>
          )}
          <Field label="Forward calls to" hint="your real phone" htmlFor="cn-fwd"><Input id="cn-fwd" type="tel" required value={f.forwardingPhone} onChange={(e) => setF({ ...f, forwardingPhone: e.target.value })} placeholder="(512) 555-0199" /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Label" htmlFor="cn-name"><Input id="cn-name" value={f.friendlyName} onChange={(e) => setF({ ...f, friendlyName: e.target.value })} /></Field>
            <Field label="Ring time" htmlFor="cn-ring"><Select id="cn-ring" value={f.ringTimeoutSeconds} onChange={(e) => setF({ ...f, ringTimeoutSeconds: Number(e.target.value) })}>{[15, 20, 25, 30, 40].map((s) => <option key={s} value={s}>{s}s</option>)}</Select></Field>
          </div>
        </form>
      </Dialog>
      <Dialog open={Boolean(releasing)} onClose={() => setReleasing(null)} title="Disconnect this number?" size="sm" footer={<><Button variant="ghost" onClick={() => setReleasing(null)}>Cancel</Button><Button variant="danger" onClick={() => releasing && release(releasing)}>Disconnect</Button></>}>
        <p className="text-sm text-fg-muted">Calls and texts to it will no longer be handled. The number stays in your Twilio account.</p>
      </Dialog>
    </>
  );
}
