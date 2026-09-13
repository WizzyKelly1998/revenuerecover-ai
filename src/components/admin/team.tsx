"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, Mail, ShieldCheck, UserPlus } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPost, ApiError } from "@/lib/client/api";
import { formatDateTime } from "@/lib/utils";
import { Badge, Card, Dialog, Field, Input, Select } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/app/page-header";
import { Logo } from "@/components/marketing/logo";

type Role = "SUPER_ADMIN" | "SUPPORT" | "READ_ONLY";
interface AdminRow { id: string; email: string; name: string; role: Role; active: boolean; mfaEnrolled: boolean; lastLoginAt: string | null; createdAt: string; status: "active" | "invited" | "invite_expired" | "mfa_pending" | "deactivated" }

const ROLE_LABEL: Record<Role, string> = { SUPER_ADMIN: "Owner", SUPPORT: "Support", READ_ONLY: "Read only" };
const ROLE_HELP: Record<Role, string> = {
  SUPER_ADMIN: "Everything, including inviting and removing other admins and changing system settings.",
  SUPPORT: "Help customers: verify emails, unlock accounts, change plans, retry jobs. Cannot manage admins or settings.",
  READ_ONLY: "Look at everything, change nothing. For finance, security reviewers, auditors.",
};

export function AdminTeam({ me }: { me: { id: string; role: string } }) {
  const toast = useToast();
  const { data, refetch } = useApi<AdminRow[]>("/api/admin/admins", { pollMs: 30_000 });
  const [inviting, setInviting] = React.useState(false);
  const [f, setF] = React.useState<{ email: string; name: string; role: Role }>({ email: "", name: "", role: "SUPPORT" });
  const [busy, setBusy] = React.useState(false);
  const [issued, setIssued] = React.useState<{ email: string; inviteUrl: string; expiresAt: string } | null>(null);
  const [confirm, setConfirm] = React.useState<{ id: string; action: "deactivate" | "reset-mfa"; name: string } | null>(null);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await apiPost<{ email: string; inviteUrl: string; expiresAt: string }>("/api/admin/admins", f);
      setInviting(false);
      setIssued(r);
      setF({ email: "", name: "", role: "SUPPORT" });
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not send invitation");
    } finally {
      setBusy(false);
    }
  }
  async function act(path: string, body: Record<string, unknown> | undefined, ok: string) {
    try {
      const r = await apiPost<{ inviteUrl?: string; email?: string; expiresAt?: string }>(path, body);
      if (r?.inviteUrl && r.email && r.expiresAt) setIssued({ email: r.email, inviteUrl: r.inviteUrl, expiresAt: r.expiresAt });
      toast.success(ok);
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed");
    }
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Copy failed — select the link and copy it manually");
    }
  }

  const statusBadge = (a: AdminRow) => {
    switch (a.status) {
      case "active": return <Badge tone="signal">active</Badge>;
      case "invited": return <Badge tone="blue">invited</Badge>;
      case "invite_expired": return <Badge tone="amber">invite expired</Badge>;
      case "mfa_pending": return <Badge tone="amber">2FA not set up</Badge>;
      default: return <Badge tone="rose">deactivated</Badge>;
    }
  };

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Admin team" description="People who can sign in to this console. Every action they take is written to the admin audit log." actions={<Button onClick={() => setInviting(true)}><UserPlus className="h-4 w-4" /> Invite admin</Button>} />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-[13px]">
          <thead className="bg-bg-subtle/60 text-[11.5px] uppercase tracking-[0.08em] text-fg-subtle"><tr><th className="px-4 py-2 font-medium">Admin</th><th className="px-4 py-2 font-medium">Role</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">2FA</th><th className="px-4 py-2 font-medium">Last sign-in</th><th className="px-4 py-2 font-medium"></th></tr></thead>
          <tbody className="divide-y divide-border">
            {data?.map((a) => {
              const isMe = a.id === me.id;
              return (
                <tr key={a.id}>
                  <td className="px-4 py-2.5"><span className="font-medium">{a.name}</span>{isMe ? <span className="ml-1.5 text-[11px] text-fg-subtle">(you)</span> : null}<span className="block text-[11.5px] text-fg-subtle">{a.email}</span></td>
                  <td className="px-4 py-2.5">
                    <Select value={a.role} disabled={isMe || !a.active} aria-label={`Role for ${a.email}`} onChange={(e) => act(`/api/admin/admins/${a.id}`, { role: e.target.value }, "Role updated")} className="h-8 w-32 text-[12.5px]">
                      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </Select>
                  </td>
                  <td className="px-4 py-2.5">{statusBadge(a)}</td>
                  <td className="px-4 py-2.5">{a.mfaEnrolled ? <span className="inline-flex items-center gap-1 text-signal"><ShieldCheck className="h-3.5 w-3.5" /> on</span> : <span className="text-fg-subtle">—</span>}</td>
                  <td className="px-4 py-2.5 text-fg-muted">{a.lastLoginAt ? formatDateTime(a.lastLoginAt) : "never"}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {a.status === "invited" || a.status === "invite_expired" ? <Button size="sm" variant="ghost" onClick={() => act(`/api/admin/admins/${a.id}/resend-invite`, undefined, "Invitation re-issued")}><Mail className="h-3.5 w-3.5" /> Resend invite</Button> : null}
                    {a.mfaEnrolled && !isMe ? <Button size="sm" variant="ghost" onClick={() => setConfirm({ id: a.id, action: "reset-mfa", name: a.name })}><KeyRound className="h-3.5 w-3.5" /> Reset 2FA</Button> : null}
                    {!isMe ? (a.active ? <Button size="sm" variant="ghost" className="text-rose" onClick={() => setConfirm({ id: a.id, action: "deactivate", name: a.name })}>Deactivate</Button> : <Button size="sm" variant="ghost" onClick={() => act(`/api/admin/admins/${a.id}`, { active: true }, "Reactivated")}>Reactivate</Button>) : null}
                  </td>
                </tr>
              );
            })}
            {data && !data.length ? <tr><td colSpan={6} className="px-4 py-8 text-center text-fg-muted">No admins yet.</td></tr> : null}
          </tbody>
        </table>
      </Card>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <Card key={r} className="p-4"><p className="text-[13px] font-semibold">{ROLE_LABEL[r]}</p><p className="mt-1 text-[12.5px] text-fg-muted">{ROLE_HELP[r]}</p></Card>)}
      </div>

      <Dialog open={inviting} onClose={() => setInviting(false)} title="Invite an admin" description="They receive an email with a link to choose a password, then set up two-factor on first sign-in. The link works for 72 hours." footer={<><Button variant="ghost" onClick={() => setInviting(false)}>Cancel</Button><Button form="invite-admin" type="submit" loading={busy}>Send invitation</Button></>}>
        <form id="invite-admin" onSubmit={invite} className="space-y-4">
          <Field label="Full name" htmlFor="ia-name"><Input id="ia-name" required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Work email" htmlFor="ia-email"><Input id="ia-email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Role" htmlFor="ia-role" hint={ROLE_HELP[f.role]}><Select id="ia-role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
        </form>
      </Dialog>

      <Dialog open={Boolean(issued)} onClose={() => setIssued(null)} title="Invitation sent" description={issued ? `Emailed to ${issued.email}. If email delivery is not set up yet, send them this link yourself — it works until ${formatDateTime(issued.expiresAt)}.` : undefined} footer={<Button onClick={() => setIssued(null)}>Done</Button>}>
        {issued ? <div className="flex items-center gap-2 rounded-xl border border-border bg-bg-subtle p-3"><code className="min-w-0 flex-1 break-all text-[12px]">{issued.inviteUrl}</code><Button size="sm" variant="secondary" onClick={() => copy(issued.inviteUrl)}><Copy className="h-3.5 w-3.5" /> Copy</Button></div> : null}
      </Dialog>

      <Dialog open={Boolean(confirm)} onClose={() => setConfirm(null)} size="sm" title={confirm?.action === "deactivate" ? `Deactivate ${confirm.name}?` : `Reset two-factor for ${confirm?.name}?`} footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button><Button variant="danger" onClick={() => { if (!confirm) return; const c = confirm; setConfirm(null); void act(c.action === "deactivate" ? `/api/admin/admins/${c.id}` : `/api/admin/admins/${c.id}/reset-mfa`, c.action === "deactivate" ? { active: false } : undefined, c.action === "deactivate" ? "Deactivated" : "Two-factor reset"); }}>{confirm?.action === "deactivate" ? "Deactivate" : "Reset 2FA"}</Button></>}>
        <p className="text-sm text-fg-muted">{confirm?.action === "deactivate" ? "They are signed out immediately and can no longer sign in. You can reactivate later." : "Use this when they lost their phone. Their sessions are signed out and they will scan a new QR code on next sign-in."}</p>
      </Dialog>
    </div>
  );
}

/** Public page: an invited admin chooses their password. */
export function AdminAcceptInvite({ token }: { token: string | null }) {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [confirmPw, setConfirmPw] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmPw) return setError("Passwords do not match.");
    setBusy(true);
    setError(null);
    try {
      const r = await apiPost<{ email: string }>("/api/admin/invite/accept", { token, password });
      setDone(r.email);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not accept invitation");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dark flex min-h-screen items-center justify-center bg-bg px-4 text-fg">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2"><Logo /><span className="font-semibold">Platform Ops</span><Badge tone="rose" className="ml-auto">Restricted</Badge></div>
        <Card className="p-6">
          {!token ? <p className="text-sm text-fg-muted">This link is missing its invitation token. Open the link from your email again.</p> : done ? (
            <div>
              <h1 className="text-lg font-semibold">You&apos;re in</h1>
              <p className="mt-1 text-[13px] text-fg-muted">Password set for {done}. Sign in now — you&apos;ll set up two-factor authentication on this first sign-in.</p>
              <Button className="mt-4 w-full" onClick={() => router.push("/ops/login")}>Go to sign-in</Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <h1 className="text-lg font-semibold">Choose your admin password</h1>
              {error ? <p role="alert" className="rounded-lg border border-rose/30 bg-rose-soft px-3 py-2 text-[13px] text-rose">{error}</p> : null}
              <Field label="Password" hint="10+ characters, letters and numbers" htmlFor="ai-pw"><Input id="ai-pw" type="password" autoComplete="new-password" required minLength={10} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
              <Field label="Confirm password" htmlFor="ai-pw2"><Input id="ai-pw2" type="password" autoComplete="new-password" required value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} /></Field>
              <Button type="submit" className="w-full" loading={busy}><ShieldCheck className="h-4 w-4" /> Set password</Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
