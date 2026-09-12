"use client";

import * as React from "react";
import { Mail, UserPlus, X } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiDelete, apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { Avatar, Badge, Card, CardBody, CardHeader, Dialog, Field, Input, Select, Switch } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

interface Member { membershipId: string; userId: string; firstName: string; lastName: string; email: string; phone: string | null; role: string; title: string | null; notifySms: boolean; notifyEmail: boolean; lastLoginAt: string | null; createdAt: string }
interface Invitation { id: string; email: string; role: string; createdAt: string; expiresAt: string }

const ROLE_DESC: Record<string, string> = { OWNER: "Everything, including billing and deleting the account.", ADMIN: "Team, integrations, settings, AI and automations. No billing.", MANAGER: "Leads, conversations, analytics, automations and the assistant.", EMPLOYEE: "Work leads, conversations and appointments." };

export function TeamSettings({ canManage, myUserId, myRole }: { canManage: boolean; myUserId: string; myRole: string }) {
  const toast = useToast();
  const { data, refetch } = useApi<{ members: Member[]; invitations: Invitation[] }>("/api/v1/team");
  const [inviting, setInviting] = React.useState(false);
  const [inv, setInv] = React.useState({ email: "", role: "EMPLOYEE" });
  const [busy, setBusy] = React.useState(false);
  const [removing, setRemoving] = React.useState<Member | null>(null);
  const assignable = myRole === "OWNER" ? ["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"] : ["ADMIN", "MANAGER", "EMPLOYEE"];

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/v1/team", inv);
      toast.success("Invitation sent", `${inv.email} has 7 days to accept.`);
      setInviting(false);
      setInv({ email: "", role: "EMPLOYEE" });
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not invite");
    } finally {
      setBusy(false);
    }
  }
  async function patch(userId: string, body: Record<string, unknown>) {
    try {
      await apiPatch(`/api/v1/team/${userId}`, body);
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update");
    }
  }
  async function remove(m: Member) {
    try {
      await apiDelete(`/api/v1/team/${m.userId}`);
      toast.success(`${m.firstName} removed`);
      setRemoving(null);
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not remove");
    }
  }

  return (
    <>
      <Card>
        <CardHeader title="Team" description="Who can see leads and take over conversations. Permissions are enforced on the server." action={canManage ? <Button size="sm" onClick={() => setInviting(true)}><UserPlus className="h-4 w-4" /> Invite</Button> : null} />
        <CardBody className="px-0 pb-0">
          <ul className="divide-y divide-border">
            {data?.members.map((m) => (
              <li key={m.membershipId} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center">
                <Avatar first={m.firstName} last={m.lastName} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium">{m.firstName} {m.lastName}{m.userId === myUserId ? <span className="ml-1.5 text-fg-subtle">(you)</span> : null}</p>
                  <p className="truncate text-[12.5px] text-fg-muted">{m.email}{m.lastLoginAt ? ` · active ${timeAgo(m.lastLoginAt)}` : " · never signed in"}</p>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[12px] text-fg-muted"><Switch checked={m.notifySms} onChange={(v) => patch(m.userId, { notifySms: v })} disabled={!canManage && m.userId !== myUserId} label="SMS alerts" />SMS</label>
                  <label className="flex items-center gap-1.5 text-[12px] text-fg-muted"><Switch checked={m.notifyEmail} onChange={(v) => patch(m.userId, { notifyEmail: v })} disabled={!canManage && m.userId !== myUserId} label="Email alerts" />Email</label>
                  {canManage && m.userId !== myUserId ? (
                    <Select value={m.role} onChange={(e) => patch(m.userId, { role: e.target.value })} className="h-8 w-32 text-[13px]" aria-label={`Role for ${m.firstName}`}>
                      {assignable.map((r) => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}
                      {!assignable.includes(m.role) ? <option value={m.role}>{m.role.charAt(0) + m.role.slice(1).toLowerCase()}</option> : null}
                    </Select>
                  ) : <Badge tone={m.role === "OWNER" ? "signal" : "neutral"}>{m.role.toLowerCase()}</Badge>}
                  {canManage && m.userId !== myUserId ? <Button size="icon" variant="ghost" onClick={() => setRemoving(m)} aria-label={`Remove ${m.firstName}`}><X className="h-4 w-4" /></Button> : null}
                </div>
              </li>
            ))}
          </ul>
          {data?.invitations.length ? (
            <div className="border-t border-border bg-bg-subtle/40 px-5 py-3">
              <p className="mb-1 text-[12px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">Pending invitations</p>
              <ul className="space-y-1">
                {data.invitations.map((i) => (
                  <li key={i.id} className="flex items-center gap-2 text-[13px]"><Mail className="h-3.5 w-3.5 text-fg-subtle" /><span className="flex-1">{i.email} · {i.role.toLowerCase()} · expires {formatDateTime(i.expiresAt, { hour: undefined, minute: undefined })}</span>{canManage ? <button onClick={() => apiDelete(`/api/v1/team/${i.id}?kind=invitation`).then(refetch)} className="text-[12px] text-fg-subtle hover:text-rose">Revoke</button> : null}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Roles" />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          {Object.entries(ROLE_DESC).map(([r, d]) => <div key={r} className="rounded-xl border border-border p-3"><p className="text-[13px] font-semibold">{r.charAt(0) + r.slice(1).toLowerCase()}</p><p className="text-[12.5px] text-fg-muted">{d}</p></div>)}
        </CardBody>
      </Card>
      <Dialog open={inviting} onClose={() => setInviting(false)} title="Invite a teammate" size="sm" footer={<><Button variant="ghost" onClick={() => setInviting(false)}>Cancel</Button><Button form="invite" type="submit" loading={busy}>Send invitation</Button></>}>
        <form id="invite" onSubmit={invite} className="space-y-4">
          <Field label="Email" htmlFor="inv-email"><Input id="inv-email" type="email" required value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} autoFocus /></Field>
          <Field label="Role" htmlFor="inv-role"><Select id="inv-role" value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>{assignable.map((r) => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}</Select></Field>
          <p className="text-[12.5px] text-fg-muted">{ROLE_DESC[inv.role]}</p>
        </form>
      </Dialog>
      <Dialog open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Remove ${removing?.firstName}?`} size="sm" footer={<><Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" onClick={() => removing && remove(removing)}>Remove</Button></>}>
        <p className="text-sm text-fg-muted">They lose access immediately. Leads assigned to them become unassigned.</p>
      </Dialog>
    </>
  );
}
