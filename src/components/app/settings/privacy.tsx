"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, ShieldAlert } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { api, apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { formatDateTime } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, Field, Input, Select } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { Org } from "./business";

export function PrivacySettings({ canManage, canDelete, canExport }: { canManage: boolean; canDelete: boolean; canExport: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const { data, refetch } = useApi<Org>("/api/v1/organization");
  const [retention, setRetention] = React.useState<string>("365");
  const [confirmOrg, setConfirmOrg] = React.useState(false);
  const [confirmUser, setConfirmUser] = React.useState(false);
  const [typed, setTyped] = React.useState("");
  const [pw, setPw] = React.useState("");
  React.useEffect(() => {
    if (data) setRetention(String(data.dataRetentionDays));
  }, [data]);

  async function saveRetention() {
    try {
      await apiPatch("/api/v1/organization", { dataRetentionDays: Number(retention) });
      toast.success("Retention updated");
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save");
    }
  }
  async function exportData(kind: "leads" | "conversations" | "full") {
    try {
      await apiPost("/api/v1/exports", { kind });
      toast.success("Export started", "You will get an email with a download link that works for 24 hours.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Export failed");
    }
  }
  async function deleteOrg() {
    try {
      await api("/api/v1/organization", { method: "DELETE" });
      toast.success("Business scheduled for deletion");
      router.push("/app/switch");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not delete");
    }
  }
  async function deleteUser() {
    try {
      await apiPost("/api/auth/delete-account", { password: pw });
      router.push("/");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not delete account");
    }
  }

  return (
    <>
      <Card>
        <CardHeader title="Data retention" description="Conversations and messages older than this are deleted automatically by a nightly job. Leads and revenue records are kept." />
        <CardBody className="flex flex-wrap items-end gap-3">
          <Field label="Keep message history for" htmlFor="ret"><Select id="ret" value={retention} onChange={(e) => setRetention(e.target.value)} disabled={!canManage} className="w-48">{[["90", "90 days"], ["180", "6 months"], ["365", "1 year"], ["730", "2 years"], ["1095", "3 years"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          {canManage ? <Button variant="secondary" onClick={saveRetention}>Save</Button> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Export your data" description="A JSON archive generated in the background and emailed to you." />
        <CardBody className="flex flex-wrap gap-2">
          {canExport ? <><Button variant="secondary" onClick={() => exportData("leads")}><Download className="h-4 w-4" /> Leads & contacts</Button><Button variant="secondary" onClick={() => exportData("conversations")}><Download className="h-4 w-4" /> Conversations & calls</Button><Button variant="secondary" onClick={() => exportData("full")}><Download className="h-4 w-4" /> Everything</Button></> : <p className="text-sm text-fg-muted">Ask an owner or manager to export data.</p>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Consent and opt-out" description="How customer texting consent is handled. This is the technical behaviour — your legal obligations depend on your state and use case." />
        <CardBody className="space-y-2 text-[13.5px] text-fg-muted">
          <p>• Customers who call or text you first are recorded with the consent source (inbound call / inbound text) and time.</p>
          <p>• STOP, UNSUBSCRIBE, CANCEL, END and QUIT immediately opt the number out; no automated or manual text can be sent to it afterwards. START or UNSTOP opts back in.</p>
          <p>• Leads you add by hand are marked <Badge tone="neutral">manual entry</Badge> — make sure you have consent before texting them.</p>
          <p className="rounded-lg border border-amber/30 p-3 text-fg"><ShieldAlert className="mr-1 inline h-4 w-4 text-amber" /> TCPA, A2P 10DLC registration and state privacy laws (such as CCPA/CPRA) require your own legal review. RevenueRecover AI provides the controls; it does not certify compliance.</p>
        </CardBody>
      </Card>

      <Card className="border-rose/30">
        <CardHeader title="Danger zone" />
        <CardBody className="space-y-4">
          {canDelete ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div><p className="text-[13.5px] font-medium">Delete this business</p><p className="text-[12.5px] text-fg-muted">Removes access immediately; all data is permanently purged after 30 days.{data?.deletionRequestedAt ? ` Deletion requested ${formatDateTime(data.deletionRequestedAt)}.` : ""}</p></div>
              <Button variant="danger" onClick={() => setConfirmOrg(true)}>Delete business</Button>
            </div>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="text-[13.5px] font-medium">Delete my user account</p><p className="text-[12.5px] text-fg-muted">You must transfer or delete any business you solely own first.</p></div>
            <Button variant="outline" onClick={() => setConfirmUser(true)}>Delete my account</Button>
          </div>
        </CardBody>
      </Card>

      <Dialog open={confirmOrg} onClose={() => setConfirmOrg(false)} title="Delete this business?" size="sm" description={`Type ${data?.name ?? "the business name"} to confirm.`} footer={<><Button variant="ghost" onClick={() => setConfirmOrg(false)}>Cancel</Button><Button variant="danger" disabled={typed !== data?.name} onClick={deleteOrg}>Permanently delete</Button></>}>
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={data?.name} aria-label="Confirm business name" />
      </Dialog>
      <Dialog open={confirmUser} onClose={() => setConfirmUser(false)} title="Delete your account?" size="sm" footer={<><Button variant="ghost" onClick={() => setConfirmUser(false)}>Cancel</Button><Button variant="danger" onClick={deleteUser} disabled={!pw}>Delete account</Button></>}>
        <Field label="Confirm your password" htmlFor="del-pw"><Input id="del-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      </Dialog>
    </>
  );
}

export function AuditSettings() {
  const { data } = useApi<Array<{ id: string; action: string; actorLabel: string | null; resourceType: string | null; ipAddress: string | null; result: string; createdAt: string; metadata: Record<string, unknown> | null }>>("/api/v1/audit?limit=200");
  return (
    <Card>
      <CardHeader title="Audit log" description="Security-relevant events for this business. Secrets and message bodies are never logged." />
      <CardBody className="px-0 pb-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="bg-bg-subtle/60 text-[11.5px] uppercase tracking-[0.08em] text-fg-subtle"><tr><th className="px-5 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Action</th><th className="px-3 py-2 font-medium">Who</th><th className="px-3 py-2 font-medium">Resource</th><th className="px-3 py-2 font-medium">IP</th><th className="px-3 py-2 font-medium">Result</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data?.map((a) => <tr key={a.id}><td className="whitespace-nowrap px-5 py-2 text-fg-muted">{formatDateTime(a.createdAt)}</td><td className="px-3 py-2 font-mono text-[12px]">{a.action}</td><td className="px-3 py-2">{a.actorLabel ?? "System"}</td><td className="px-3 py-2 text-fg-muted">{a.resourceType ?? ""}</td><td className="px-3 py-2 text-fg-subtle">{a.ipAddress ?? ""}</td><td className="px-3 py-2"><Badge tone={a.result === "success" ? "signal" : "rose"}>{a.result}</Badge></td></tr>)}
              {data && !data.length ? <tr><td colSpan={6} className="px-5 py-8 text-center text-fg-muted">No events yet.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </CardBody>
    </Card>
  );
}
