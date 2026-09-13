"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, Search, ShieldCheck } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPost, ApiError } from "@/lib/client/api";
import { cn, formatDateTime, formatMoney, formatNumber, STATUS_LABELS } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, Field, Input, Select, Skeleton, Stat, Switch, statusTone } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { QrCode } from "@/components/app/settings/account";
import { PageHeader } from "@/components/app/page-header";
import { Logo } from "@/components/marketing/logo";

/* ---------------------------------------------------------------- login */
export function AdminLogin() {
  const router = useRouter();
  const [f, setF] = React.useState({ email: "", password: "" });
  const [stage, setStage] = React.useState<"password" | "mfa" | "setup">("password");
  const [setup, setSetup] = React.useState<{ otpauthUrl: string; secret: string } | null>(null);
  const [code, setCode] = React.useState("");
  const [recovery, setRecovery] = React.useState<string[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (stage === "password") {
        const r = await apiPost<{ mfaRequired?: boolean; mfaSetupRequired?: boolean; otpauthUrl?: string; secret?: string }>("/api/admin/login", f);
        if (r.mfaSetupRequired && r.otpauthUrl && r.secret) {
          setSetup({ otpauthUrl: r.otpauthUrl, secret: r.secret });
          setStage("setup");
        } else setStage("mfa");
      } else {
        const r = await apiPost<{ recoveryCodes?: string[] }>("/api/admin/mfa", { code });
        if (r.recoveryCodes) setRecovery(r.recoveryCodes);
        else {
          router.push("/ops");
          router.refresh();
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed");
      setCode("");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dark flex min-h-screen items-center justify-center bg-bg px-4 text-fg">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2"><Logo /><span className="font-semibold">Platform Ops</span><Badge tone="rose" className="ml-auto">Restricted</Badge></div>
        <Card className="p-6">
          {recovery ? (
            <div>
              <h1 className="text-lg font-semibold">Save your recovery codes</h1>
              <p className="mt-1 text-[13px] text-fg-muted">Each works once. They will not be shown again.</p>
              <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-bg-subtle p-3 font-mono text-[12.5px]">{recovery.map((c) => <span key={c}>{c}</span>)}</div>
              <Button className="mt-4 w-full" onClick={() => { router.push("/ops"); router.refresh(); }}>Continue</Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <h1 className="text-lg font-semibold">{stage === "password" ? "Administrator sign-in" : stage === "setup" ? "Set up two-factor" : "Two-factor code"}</h1>
              {error ? <p role="alert" className="rounded-lg border border-rose/30 bg-rose-soft px-3 py-2 text-[13px] text-rose">{error}</p> : null}
              {stage === "password" ? (
                <>
                  <Field label="Email" htmlFor="ad-email"><Input id="ad-email" type="email" required autoFocus value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
                  <Field label="Password" htmlFor="ad-pw"><Input id="ad-pw" type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
                </>
              ) : (
                <>
                  {stage === "setup" && setup ? <div className="rounded-xl bg-bg-subtle p-3"><p className="mb-2 text-[13px] text-fg-muted">Two-factor is mandatory for administrators. Scan this, then enter the code.</p><QrCode value={setup.otpauthUrl} size={160} /><p className="mt-2 break-all text-center font-mono text-[11px] text-fg-subtle">{setup.secret}</p></div> : null}
                  <Field label="6-digit code" htmlFor="ad-code"><Input id="ad-code" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value)} /></Field>
                </>
              )}
              <Button type="submit" className="w-full" loading={busy}><ShieldCheck className="h-4 w-4" /> {stage === "password" ? "Continue" : "Verify"}</Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- overview */
interface Overview { businesses: { total: number; demo: number; newLast30d: number }; subscriptions: { active: number; trialing: number; churned: number; mrrCents: number; arrCents: number }; users: { total: number; activeLast24h: number }; messaging: { sentLast30d: number; receivedLast30d: number }; ai: { runsLast30d: number; tokensLast30d: number; errorsLast30d: number }; jobs: Record<string, number>; webhooks: { failedLast24h: number; totalLast24h: number }; auth: { failedLast24h: number; totalLast24h: number }; security: { eventsLast24h: number; criticalLast24h: number }; api: { p50Ms: number | null; p95Ms: number | null; errors: number; sampled: number }; support: { openIssues: number }; system: Record<string, { configured?: boolean; provider?: string }> }

export function AdminOverview() {
  const { data, loading, refetch } = useApi<Overview>("/api/admin/overview", { pollMs: 30_000 });
  if (loading && !data) return <Skeleton className="h-96" />;
  if (!data) return null;
  const d = data;
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Platform overview" description="Live health of the whole deployment." actions={<Button variant="secondary" size="sm" onClick={refetch}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Real businesses" value={formatNumber(d.businesses.total)} hint={`${d.businesses.newLast30d} new in 30d · ${d.businesses.demo} demo workspace${d.businesses.demo === 1 ? "" : "s"} (not counted)`} />
        <Stat label="Active subscriptions" value={formatNumber(d.subscriptions.active)} hint={`${d.subscriptions.trialing} trialing · ${d.subscriptions.churned} churned`} tone="signal" />
        <Stat label="MRR" value={formatMoney(d.subscriptions.mrrCents)} hint={`ARR ${formatMoney(d.subscriptions.arrCents)}`} tone="signal" />
        <Stat label="Users" value={formatNumber(d.users.total)} hint={`${d.users.activeLast24h} active in 24h`} />
        <Stat label="Messages (30d)" value={`${formatNumber(d.messaging.sentLast30d)} / ${formatNumber(d.messaging.receivedLast30d)}`} hint="sent / received" />
        <Stat label="AI runs (30d)" value={formatNumber(d.ai.runsLast30d)} hint={`${formatNumber(d.ai.tokensLast30d)} tokens · ${d.ai.errorsLast30d} errors`} />
        <Stat label="Failed jobs" value={formatNumber(d.jobs.DEAD)} hint={`${d.jobs.PENDING} pending · ${d.jobs.RUNNING} running`} tone={d.jobs.DEAD > 0 ? "amber" : "neutral"} />
        <Stat label="Failed webhooks (24h)" value={formatNumber(d.webhooks.failedLast24h)} hint={`${d.webhooks.totalLast24h} received`} tone={d.webhooks.failedLast24h > 0 ? "amber" : "neutral"} />
        <Stat label="API p95" value={d.api.p95Ms != null ? `${d.api.p95Ms} ms` : "—"} hint={`p50 ${d.api.p50Ms ?? "—"} ms · ${d.api.errors} 5xx in sample`} />
        <Stat label="Auth failures (24h)" value={formatNumber(d.auth.failedLast24h)} hint={`${d.auth.totalLast24h} attempts`} />
        <Stat label="Security events (24h)" value={formatNumber(d.security.eventsLast24h)} hint={`${d.security.criticalLast24h} critical`} tone={d.security.criticalLast24h > 0 ? "amber" : "neutral"} />
        <Stat label="Open support inquiries" value={formatNumber(d.support.openIssues)} />
      </div>
      <Card className="mt-4">
        <CardHeader title="System configuration" description="Presence only. Secret values are never displayed." />
        <CardBody className="grid gap-2 sm:grid-cols-3">
          {Object.entries(d.system).map(([k, v]) => <div key={k} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-[13px]"><span className="font-medium capitalize">{k}</span><Badge tone={v.configured ? "signal" : "amber"}>{v.provider ? `${v.provider} · ` : ""}{v.configured ? "configured" : "not configured"}</Badge></div>)}
        </CardBody>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- generic table pages */
function useSearch() {
  const [q, setQ] = React.useState("");
  const [d, setD] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setD(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  return { q, setQ, d };
}

export function AdminOrganizations() {
  const s = useSearch();
  const { data, loading } = useApi<{ items: Array<{ id: string; name: string; slug: string; industry: string; isDemo: boolean; createdAt: string; onboardingCompletedAt: string | null; plan: string | null; status: string | null; trialEndsAt: string | null }>; total: number }>(`/api/admin/organizations?search=${encodeURIComponent(s.d)}&pageSize=50`);
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Businesses" description={data ? `${data.total} total` : ""} actions={<div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" /><Input value={s.q} onChange={(e) => s.setQ(e.target.value)} placeholder="Search name or slug" className="w-64 pl-9" aria-label="Search" /></div>} />
      <Card className="overflow-x-auto">
        {loading && !data ? <Skeleton className="m-4 h-64" /> : (
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead className="bg-bg-subtle/60 text-[11.5px] uppercase tracking-[0.08em] text-fg-subtle"><tr><th className="px-4 py-2 font-medium">Business</th><th className="px-4 py-2 font-medium">Industry</th><th className="px-4 py-2 font-medium">Plan</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Onboarded</th><th className="px-4 py-2 font-medium">Created</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data?.items.map((o) => <tr key={o.id} className="hover:bg-bg-subtle/60"><td className="px-4 py-2.5"><Link href={`/ops/organizations/${o.id}`} className="font-medium hover:underline">{o.name}</Link>{o.isDemo ? <Badge tone="violet" className="ml-2">demo</Badge> : null}<span className="block text-[11.5px] text-fg-subtle">{o.slug}</span></td><td className="px-4 py-2.5 text-fg-muted">{o.industry}</td><td className="px-4 py-2.5">{o.plan ?? "—"}</td><td className="px-4 py-2.5">{o.status ? <Badge tone={statusTone(o.status)}>{o.status.toLowerCase()}</Badge> : "—"}</td><td className="px-4 py-2.5">{o.onboardingCompletedAt ? "Yes" : "No"}</td><td className="px-4 py-2.5 text-fg-muted">{formatDateTime(o.createdAt, { year: "numeric" })}</td></tr>)}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

export function AdminOrganizationDetail({ id }: { id: string }) {
  const toast = useToast();
  const { data, loading, refetch } = useApi<{ org: { id: string; name: string; slug: string; industry: string; isDemo: boolean; createdAt: string; deletedAt: string | null; onboardingCompletedAt: string | null; timezone: string }; subscription: { planCode: string; status: string; interval: string; trialEndsAt: string | null; currentPeriodEnd: string | null; stripeSubscriptionId: string | null } | null; members: Array<{ userId: string; email: string; name: string; role: string; lastLoginAt: string | null }>; numbers: Array<{ e164: string; status: string; provider: string }>; usage: Array<{ period: string; metric: string; quantity: number }>; counts: { leads: number; conversations: number; calls: number } }>(`/api/admin/organizations/${id}`);
  const [sub, setSub] = React.useState({ planCode: "", status: "" });
  React.useEffect(() => {
    if (data?.subscription) setSub({ planCode: data.subscription.planCode, status: data.subscription.status });
  }, [data]);
  async function saveSub() {
    try {
      await apiPost(`/api/admin/organizations/${id}/subscription`, sub);
      toast.success("Subscription overridden (audited)");
      refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    }
  }
  async function suspend(suspendIt: boolean) {
    try {
      await apiPost(`/api/admin/organizations/${id}/suspend`, { suspend: suspendIt });
      toast.success(suspendIt ? "Business suspended" : "Business restored");
      refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    }
  }
  if (loading && !data) return <Skeleton className="h-96" />;
  if (!data) return null;
  return (
    <div className="mx-auto max-w-[1100px]">
      <Link href="/ops/organizations" className="text-[13px] text-fg-muted hover:text-fg">← Businesses</Link>
      <PageHeader title={data.org.name} description={`${data.org.industry} · ${data.org.timezone} · created ${formatDateTime(data.org.createdAt, { year: "numeric" })}`} actions={data.org.deletedAt ? <Button variant="secondary" onClick={() => suspend(false)}>Restore</Button> : <Button variant="danger" onClick={() => suspend(true)}>Suspend</Button>} className="mt-2" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader title="Subscription" description="Manual overrides are written to the admin audit log." /><CardBody className="grid gap-3 sm:grid-cols-3">
          <Field label="Plan" htmlFor="ao-plan"><Select id="ao-plan" value={sub.planCode} onChange={(e) => setSub({ ...sub, planCode: e.target.value })}><option value="STARTER">Starter</option><option value="BUSINESS">Business</option><option value="PRO">Pro</option></Select></Field>
          <Field label="Status" htmlFor="ao-status"><Select id="ao-status" value={sub.status} onChange={(e) => setSub({ ...sub, status: e.target.value })}>{["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED", "UNPAID", "PAUSED"].map((x) => <option key={x} value={x}>{x.toLowerCase()}</option>)}</Select></Field>
          <div className="flex items-end"><Button onClick={saveSub}>Apply</Button></div>
          <p className="text-[12px] text-fg-subtle sm:col-span-3">Stripe subscription: {data.subscription?.stripeSubscriptionId ?? "none"} · period ends {data.subscription?.currentPeriodEnd ? formatDateTime(data.subscription.currentPeriodEnd) : "—"}</p>
        </CardBody></Card>
        <Card><CardHeader title="Volume" /><CardBody className="grid grid-cols-3 gap-3 text-center">{[["Leads", data.counts.leads], ["Conversations", data.counts.conversations], ["Calls", data.counts.calls]].map(([l, v]) => <div key={l as string}><p className="text-2xl font-semibold tnum">{formatNumber(v as number)}</p><p className="text-[12px] text-fg-muted">{l as string}</p></div>)}</CardBody></Card>
        <Card><CardHeader title="Members" /><CardBody><ul className="divide-y divide-border text-[13px]">{data.members.map((m) => <li key={m.userId} className="flex items-center justify-between py-2"><span>{m.name} <span className="text-fg-subtle">{m.email}</span></span><span className="flex items-center gap-2"><Badge tone="neutral">{m.role.toLowerCase()}</Badge><span className="text-fg-subtle">{m.lastLoginAt ? formatDateTime(m.lastLoginAt) : "never"}</span></span></li>)}</ul></CardBody></Card>
        <Card><CardHeader title="Numbers & usage" /><CardBody className="space-y-3 text-[13px]"><div>{data.numbers.length ? data.numbers.map((n) => <span key={n.e164} className="mr-2 inline-flex items-center gap-1">{n.e164} <Badge tone={n.status === "ACTIVE" ? "signal" : "amber"}>{n.provider.toLowerCase()}</Badge></span>) : <span className="text-fg-muted">No numbers</span>}</div><table className="w-full"><tbody className="divide-y divide-border">{data.usage.slice(0, 10).map((u) => <tr key={`${u.period}-${u.metric}`}><td className="py-1 text-fg-muted">{u.period}</td><td className="py-1">{u.metric}</td><td className="py-1 text-right tnum">{formatNumber(u.quantity)}</td></tr>)}</tbody></table></CardBody></Card>
      </div>
    </div>
  );
}

export function AdminUsers({ isOwner }: { isOwner: boolean }) {
  const toast = useToast();
  const s = useSearch();
  const [resetLink, setResetLink] = React.useState<{ url: string; email: string; expiresAt: string } | null>(null);
  async function issueReset(id: string) {
    try {
      setResetLink(await apiPost<{ url: string; email: string; expiresAt: string }>(`/api/admin/users/${id}/password-reset-link`));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    }
  }
  const { data, refetch } = useApi<{ items: Array<{ id: string; email: string; firstName: string; lastName: string; emailVerifiedAt: string | null; mfaEnabled: boolean; lockedUntil: string | null; lastLoginAt: string | null; createdAt: string; deletedAt: string | null }>; total: number }>(`/api/admin/users?search=${encodeURIComponent(s.d)}&pageSize=50`);
  async function act(path: string, ok: string) {
    try {
      await apiPost(path);
      toast.success(ok);
      refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    }
  }
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Users" description={data ? `${data.total} total` : ""} actions={<Input value={s.q} onChange={(e) => s.setQ(e.target.value)} placeholder="Search email or last name" className="w-64" aria-label="Search" />} />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-[13px]">
          <thead className="bg-bg-subtle/60 text-[11.5px] uppercase tracking-[0.08em] text-fg-subtle"><tr><th className="px-4 py-2 font-medium">User</th><th className="px-4 py-2 font-medium">Verified</th><th className="px-4 py-2 font-medium">MFA</th><th className="px-4 py-2 font-medium">Last login</th><th className="px-4 py-2 font-medium">State</th><th className="px-4 py-2 font-medium"></th></tr></thead>
          <tbody className="divide-y divide-border">
            {data?.items.map((u) => <tr key={u.id}><td className="px-4 py-2.5"><span className="font-medium">{u.firstName} {u.lastName}</span><span className="block text-[11.5px] text-fg-subtle">{u.email}</span></td><td className="px-4 py-2.5">{u.emailVerifiedAt ? "Yes" : "No"}</td><td className="px-4 py-2.5">{u.mfaEnabled ? <Badge tone="signal">on</Badge> : "—"}</td><td className="px-4 py-2.5 text-fg-muted">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "never"}</td><td className="px-4 py-2.5">{u.deletedAt ? <Badge tone="rose">deleted</Badge> : u.lockedUntil && new Date(u.lockedUntil) > new Date() ? <Badge tone="amber">locked</Badge> : <Badge tone="neutral">active</Badge>}</td><td className="px-4 py-2.5 text-right whitespace-nowrap">{!u.emailVerifiedAt && !u.deletedAt ? <Button size="sm" variant="ghost" onClick={() => act(`/api/admin/users/${u.id}/verify-email`, "Email marked verified")}>Verify email</Button> : null}{isOwner && !u.deletedAt ? <Button size="sm" variant="ghost" onClick={() => issueReset(u.id)}>Reset password link</Button> : null}<Button size="sm" variant="ghost" onClick={() => act(`/api/admin/users/${u.id}/unlock`, "Unlocked")}>Unlock</Button><Button size="sm" variant="ghost" onClick={() => act(`/api/admin/users/${u.id}/revoke-sessions`, "Sessions revoked")}>Revoke sessions</Button></td></tr>)}
          </tbody>
        </table>
      </Card>
      <Dialog open={Boolean(resetLink)} onClose={() => setResetLink(null)} title="Password reset link" description={resetLink ? `Also emailed to ${resetLink.email} (if email delivery is configured). Single use, valid until ${formatDateTime(resetLink.expiresAt)}. Send it only to the account owner.` : undefined} footer={<Button onClick={() => setResetLink(null)}>Done</Button>}>
        {resetLink ? <div className="flex items-center gap-2 rounded-xl border border-border bg-bg-subtle p-3"><code className="min-w-0 flex-1 break-all text-[12px]">{resetLink.url}</code><Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(resetLink.url).then(() => toast.success("Copied"), () => toast.error("Copy failed"))}>Copy</Button></div> : null}
      </Dialog>
    </div>
  );
}

export function AdminJobs() {
  const toast = useToast();
  const { data, refetch } = useApi<Array<{ id: string; type: string; status: string; attempts: number; maxAttempts: number; lastError: string | null; organizationId: string | null; createdAt: string; payload: Record<string, unknown> }>>("/api/admin/jobs", { pollMs: 20_000 });
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Failed jobs" description="Jobs that exhausted retries. Retrying re-runs the handler with the same idempotency guarantees." />
      <Card>
        {!data?.length ? <p className="p-6 text-sm text-fg-muted">No failed jobs.</p> : <ul className="divide-y divide-border">{data.map((j) => <li key={j.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center"><div className="min-w-0 flex-1"><p className="font-mono text-[13px]">{j.type} <Badge tone={statusTone(j.status)}>{j.status.toLowerCase()}</Badge> <span className="text-fg-subtle">{j.attempts}/{j.maxAttempts}</span></p><p className="truncate text-[12.5px] text-rose">{j.lastError}</p><p className="text-[11.5px] text-fg-subtle">{formatDateTime(j.createdAt)} · org {j.organizationId ?? "—"}</p></div><Button size="sm" variant="secondary" onClick={() => apiPost(`/api/admin/jobs/${j.id}/retry`).then(() => { toast.success("Queued"); refetch(); })}>Retry</Button></li>)}</ul>}
      </Card>
    </div>
  );
}

export function AdminWebhooks() {
  const [status, setStatus] = React.useState("");
  const { data } = useApi<Array<{ id: string; provider: string; externalId: string; eventType: string; status: string; error: string | null; attempts: number; receivedAt: string }>>(`/api/admin/webhooks${status ? `?status=${status}` : ""}`, { pollMs: 20_000 });
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title="Webhook events" description="Every inbound provider event, verified and de-duplicated." actions={<Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-40" aria-label="Status"><option value="">All</option><option value="FAILED">Failed</option><option value="PROCESSED">Processed</option><option value="IGNORED">Ignored</option><option value="RECEIVED">Received</option></Select>} />
      <Card className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-[13px]"><thead className="bg-bg-subtle/60 text-[11.5px] uppercase tracking-[0.08em] text-fg-subtle"><tr><th className="px-4 py-2 font-medium">Received</th><th className="px-4 py-2 font-medium">Provider</th><th className="px-4 py-2 font-medium">Event</th><th className="px-4 py-2 font-medium">External id</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Error</th></tr></thead><tbody className="divide-y divide-border">{data?.map((w) => <tr key={w.id}><td className="whitespace-nowrap px-4 py-2 text-fg-muted">{formatDateTime(w.receivedAt)}</td><td className="px-4 py-2">{w.provider}</td><td className="px-4 py-2 font-mono text-[12px]">{w.eventType}</td><td className="max-w-[200px] truncate px-4 py-2 font-mono text-[11.5px] text-fg-subtle">{w.externalId}</td><td className="px-4 py-2"><Badge tone={statusTone(w.status)}>{w.status.toLowerCase()}</Badge></td><td className="max-w-[260px] truncate px-4 py-2 text-rose">{w.error}</td></tr>)}</tbody></table></Card>
    </div>
  );
}

type SimpleFormat = "text" | "datetime" | "json" | "severity";

function formatCell(v: unknown, format: SimpleFormat = "text"): React.ReactNode {
  if (v === null || v === undefined || v === "") return <span className="text-fg-subtle">—</span>;
  switch (format) {
    case "datetime":
      return formatDateTime(String(v));
    case "json":
      return <span title={JSON.stringify(v)}>{JSON.stringify(v)}</span>;
    case "severity": {
      const sev = String(v).toUpperCase();
      return <Badge tone={sev === "CRITICAL" ? "rose" : sev === "WARN" ? "amber" : "neutral"}>{sev.toLowerCase()}</Badge>;
    }
    default:
      return String(v);
  }
}

/**
 * Generic polling table for admin lists. Server pages pass a plain column spec (no functions —
 * server components cannot hand functions to client components), so formatting is by name.
 */
export function AdminSimpleList({ title, description, path, columns }: { title: string; description: string; path: string; columns: Array<{ key: string; label: string; format?: SimpleFormat }> }) {
  const { data } = useApi<Array<Record<string, unknown>>>(path, { pollMs: 30_000 });
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={title} description={description} />
      <Card className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-[13px]"><thead className="bg-bg-subtle/60 text-[11.5px] uppercase tracking-[0.08em] text-fg-subtle"><tr>{columns.map((c) => <th key={c.key} className="px-4 py-2 font-medium">{c.label}</th>)}</tr></thead><tbody className="divide-y divide-border">{data?.map((row, i) => <tr key={String(row.id ?? row.key ?? i)}>{columns.map((c) => <td key={c.key} className="max-w-[320px] truncate px-4 py-2">{formatCell(row[c.key], c.format)}</td>)}</tr>)}{data && !data.length ? <tr><td colSpan={columns.length} className="px-4 py-8 text-center text-fg-muted">Nothing yet.</td></tr> : null}</tbody></table></Card>
    </div>
  );
}

export function AdminFlags() {
  const toast = useToast();
  const { data, refetch } = useApi<Array<{ key: string; description: string | null; enabled: boolean; overrides: Record<string, boolean> }>>("/api/admin/flags");
  const [key, setKey] = React.useState("");
  const [desc, setDesc] = React.useState("");
  async function set(k: string, body: Record<string, unknown>) {
    try {
      await apiPost(`/api/admin/flags/${k}`, body);
      refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    }
  }
  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader title="Feature flags" description="Global toggles with optional per-business overrides. Read with isFeatureEnabled() in code." />
      <Card><CardBody className="pt-5"><form onSubmit={(e) => { e.preventDefault(); set(key, { enabled: false, description: desc }).then(() => { setKey(""); setDesc(""); }); }} className="flex flex-wrap items-end gap-2"><Field label="Key" htmlFor="fl-key"><Input id="fl-key" value={key} onChange={(e) => setKey(e.target.value)} placeholder="new_dashboard" pattern="[a-z0-9_.-]{2,64}" required /></Field><Field label="Description" htmlFor="fl-desc"><Input id="fl-desc" value={desc} onChange={(e) => setDesc(e.target.value)} /></Field><Button type="submit" variant="secondary">Create</Button></form></CardBody></Card>
      <Card className="mt-4">{!data?.length ? <p className="p-6 text-sm text-fg-muted">No flags.</p> : <ul className="divide-y divide-border">{data.map((f) => <li key={f.key} className="flex items-center gap-3 px-4 py-3"><div className="flex-1"><p className="font-mono text-[13px]">{f.key}</p><p className="text-[12px] text-fg-muted">{f.description}{Object.keys(f.overrides).length ? ` · ${Object.keys(f.overrides).length} override(s)` : ""}</p></div><Switch checked={f.enabled} onChange={(v) => set(f.key, { enabled: v })} label={f.key} /></li>)}</ul>}</Card>
    </div>
  );
}

export function AdminSettings() {
  const toast = useToast();
  const { data, refetch } = useApi<Array<{ key: string; value: unknown }>>("/api/admin/settings");
  const keys = [["support_email", "Support inbox email (contact form forwards here)"], ["maintenance_banner", "Maintenance banner text (empty to hide)"], ["signup_enabled", "Allow new signups (true/false)"], ["default_trial_days", "Trial length in days"]];
  const [vals, setVals] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    if (data) setVals(Object.fromEntries(data.map((d) => [d.key, typeof d.value === "string" ? d.value : JSON.stringify(d.value)])));
  }, [data]);
  async function save(k: string) {
    const raw = vals[k] ?? "";
    let value: unknown = raw;
    if (raw === "true") value = true;
    else if (raw === "false") value = false;
    else if (/^\d+$/.test(raw)) value = Number(raw);
    try {
      await apiPost(`/api/admin/settings/${k}`, { value });
      toast.success("Saved");
      refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    }
  }
  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader title="System settings" description="Non-secret runtime configuration. Secrets stay in the environment." />
      <Card><CardBody className="space-y-4 pt-5">{keys.map(([k, label]) => <div key={k} className="flex flex-wrap items-end gap-2"><Field label={label} htmlFor={`st-${k}`} className="flex-1"><Input id={`st-${k}`} value={vals[k] ?? ""} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /></Field><Button variant="secondary" onClick={() => save(k)}>Save</Button></div>)}</CardBody></Card>
    </div>
  );
}

export function AdminSupport() {
  const toast = useToast();
  const { data, refetch } = useApi<Array<{ key: string; name: string; email: string; company?: string; message: string; receivedAt: string; status: string }>>("/api/admin/support", { pollMs: 30_000 });
  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader title="Support inbox" description="Messages from the public contact form." />
      <div className="space-y-3">{!data?.length ? <Card className="p-6 text-sm text-fg-muted">No inquiries.</Card> : data.map((m) => <Card key={m.key} className={cn("p-4", m.status === "resolved" && "opacity-60")}><div className="flex items-start justify-between gap-3"><div><p className="text-[13.5px] font-medium">{m.name} <span className="text-fg-subtle">{m.email}{m.company ? ` · ${m.company}` : ""}</span></p><p className="text-[11.5px] text-fg-subtle">{formatDateTime(m.receivedAt)}</p></div>{m.status !== "resolved" ? <Button size="sm" variant="secondary" onClick={() => apiPost(`/api/admin/support/${encodeURIComponent(m.key)}/resolve`).then(() => { toast.success("Resolved"); refetch(); })}>Resolve</Button> : <Badge tone="signal">resolved</Badge>}</div><p className="mt-2 whitespace-pre-wrap text-[13.5px]">{m.message}</p></Card>)}</div>
    </div>
  );
}

export { STATUS_LABELS };
