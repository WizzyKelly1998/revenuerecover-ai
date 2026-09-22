"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Check, CreditCard, ExternalLink } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPost, ApiError } from "@/lib/client/api";
import { cn, formatDateTime, formatMoney, formatNumber } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, SegmentedTabs, Skeleton, statusTone } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

interface Plan { code: "STARTER" | "BUSINESS" | "PRO"; name: string; description: string; monthlyPriceCents: number; yearlyPriceCents: number; limits: Record<string, number | boolean>; features: string[]; highlight?: boolean }
interface Overview {
  configured: boolean;
  subscription: { planCode: string; planName?: string; status: string; interval: string; currentPeriodEnd: string | null; trialEndsAt: string | null; cancelAtPeriodEnd: boolean; hasStripeSubscription: boolean } | null;
  limits: Record<string, number | boolean> | null;
  usage: Record<string, number>;
  invoices: Array<{ id: string; number: string | null; status: string; amountDueCents: number; amountPaidCents: number; hostedInvoiceUrl: string | null; invoicePdfUrl: string | null; createdAt: string; paidAt: string | null }>;
  plans: Plan[];
}

export function BillingSettings({ canManage, isDemo }: { canManage: boolean; isDemo: boolean }) {
  const toast = useToast();
  const params = useSearchParams();
  const { data, loading, refetch } = useApi<Overview>("/api/v1/billing/overview");
  const [interval, setInterval_] = React.useState<"MONTH" | "YEAR">("MONTH");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  React.useEffect(() => {
    if (params.get("success")) toast.success("Subscription active", "Thanks — your plan is live.");
    if (params.get("changed")) toast.success("Plan changed");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function choose(plan: Plan["code"]) {
    setBusy(plan);
    try {
      const r = await apiPost<{ url: string }>("/api/v1/billing/checkout", { plan, interval });
      window.location.href = r.url;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not start checkout");
      setBusy(null);
    }
  }
  async function portal() {
    setBusy("portal");
    try {
      const r = await apiPost<{ url: string }>("/api/v1/billing/portal");
      window.location.href = r.url;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not open billing portal");
      setBusy(null);
    }
  }
  async function cancel(cancelAtPeriodEnd: boolean) {
    try {
      await apiPost("/api/v1/billing/cancel", { cancel: cancelAtPeriodEnd });
      toast.success(cancelAtPeriodEnd ? "Cancellation scheduled" : "Subscription will renew");
      setCancelOpen(false);
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed");
    }
  }

  if (loading && !data) return <Skeleton className="h-80" />;
  if (!data) return null;
  const sub = data.subscription;
  const usageRows = [
    { label: "Messages sent", used: data.usage.SMS_SENT, limit: data.limits?.smsPerMonth as number },
    { label: "AI conversations", used: data.usage.AI_CONVERSATION, limit: data.limits?.aiConversationsPerMonth as number },
    { label: "AI tokens", used: data.usage.AI_TOKENS, limit: data.limits?.aiTokensPerMonth as number },
  ];

  return (
    <>
      <Card>
        <CardHeader title="Current plan" action={sub ? <Badge tone={statusTone(sub.status)} dot>{sub.status.toLowerCase().replace("_", " ")}</Badge> : null} />
        <CardBody className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <p className="text-xl font-semibold">{sub?.planName ?? sub?.planCode ?? "No plan"} {sub ? <span className="text-sm font-normal text-fg-muted">· billed {sub.interval === "YEAR" ? "yearly" : "monthly"}</span> : null}</p>
            <p className="mt-1 text-sm text-fg-muted">
              {sub?.status === "TRIALING" && sub.trialEndsAt ? `Free trial ends ${formatDateTime(sub.trialEndsAt, { hour: undefined, minute: undefined })}. Pick a plan below to keep everything running.` : sub?.cancelAtPeriodEnd && sub.currentPeriodEnd ? `Cancels on ${formatDateTime(sub.currentPeriodEnd, { hour: undefined, minute: undefined })}.` : sub?.currentPeriodEnd ? `Renews ${formatDateTime(sub.currentPeriodEnd, { hour: undefined, minute: undefined })}.` : ""}
            </p>
            {!data.configured && !isDemo ? <p className="mt-2 rounded-lg border border-amber/30 bg-amber-soft px-3 py-2 text-[12.5px]">Stripe is not configured on this deployment yet, so checkout is disabled. See docs/STRIPE.md.</p> : null}
            {isDemo ? <p className="mt-2 rounded-lg border border-violet/30 bg-violet-soft px-3 py-2 text-[12.5px]">Billing is disabled in the demo workspace.</p> : null}
          </div>
          {canManage && sub?.hasStripeSubscription ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={portal} loading={busy === "portal"}><CreditCard className="h-4 w-4" /> Manage payment & invoices</Button>
              {sub.cancelAtPeriodEnd ? <Button variant="ghost" onClick={() => cancel(false)}>Keep subscription</Button> : <Button variant="ghost" onClick={() => setCancelOpen(true)}>Cancel</Button>}
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Usage this month" description="Limits reset on the first of each month. The assistant pauses gracefully at the limit and your team is notified." />
        <CardBody className="space-y-3">
          {usageRows.map((r) => {
            const pct = r.limit ? Math.min(100, Math.round((r.used / r.limit) * 100)) : 0;
            return (
              <div key={r.label}>
                <div className="flex justify-between text-[13px]"><span>{r.label}</span><span className="tnum text-fg-muted">{formatNumber(r.used)} / {formatNumber(r.limit)}</span></div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-inset"><div className={cn("h-full rounded-full transition-[width]", pct >= 90 ? "bg-rose" : pct >= 70 ? "bg-amber" : "bg-signal")} style={{ width: `${pct}%` }} /></div>
              </div>
            );
          })}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Plans" description="Change any time. Upgrades apply immediately and are prorated; downgrades apply at renewal." action={<SegmentedTabs ariaLabel="Billing interval" value={interval} onChange={setInterval_} options={[{ value: "MONTH", label: "Monthly" }, { value: "YEAR", label: "Yearly · 2 months free" }]} />} />
        <CardBody className="grid gap-3 md:grid-cols-3">
          {data.plans.map((p) => {
            const current = sub?.planCode === p.code && sub.status !== "CANCELED";
            const price = interval === "YEAR" ? p.yearlyPriceCents / 12 : p.monthlyPriceCents;
            return (
              <div key={p.code} className={cn("flex flex-col rounded-2xl border p-4", p.highlight ? "border-signal/50 shadow-glow" : "border-border", current && "bg-signal-soft/30")}>
                <div className="flex items-center justify-between"><p className="font-semibold">{p.name}</p>{p.highlight ? <Badge tone="signal">Most popular</Badge> : null}</div>
                <p className="mt-2 text-[28px] font-semibold tracking-[-0.02em] tnum">{formatMoney(price)}<span className="text-sm font-normal text-fg-muted">/mo</span></p>
                <p className="text-[12.5px] text-fg-muted">{interval === "YEAR" ? `${formatMoney(p.yearlyPriceCents)} billed yearly` : "billed monthly"}</p>
                <ul className="mt-3 flex-1 space-y-1.5 text-[13px]">{p.features.slice(0, 6).map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal" />{f}</li>)}</ul>
                {canManage && !isDemo ? <Button className="mt-4" variant={current ? "secondary" : p.highlight ? "signal" : "primary"} disabled={current || !data.configured} loading={busy === p.code} onClick={() => choose(p.code)}>{current ? "Current plan" : sub?.hasStripeSubscription ? `Switch to ${p.name}` : `Choose ${p.name}`}</Button> : null}
              </div>
            );
          })}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Invoices" />
        <CardBody>
          {!data.invoices.length ? <p className="text-sm text-fg-muted">No invoices yet.</p> : (
            <ul className="divide-y divide-border">
              {data.invoices.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-2 text-[13px]">
                  <span className="w-28 text-fg-muted">{formatDateTime(i.createdAt, { hour: undefined, minute: undefined, year: "numeric" })}</span>
                  <span className="flex-1">{i.number ?? "Invoice"}</span>
                  <span className="tnum">{formatMoney(i.amountDueCents)}</span>
                  <Badge tone={i.status === "PAID" ? "signal" : i.status === "OPEN" ? "amber" : "neutral"}>{i.status.toLowerCase()}</Badge>
                  {i.hostedInvoiceUrl ? <a href={i.hostedInvoiceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-signal-strong hover:underline">View <ExternalLink className="h-3 w-3" /></a> : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel at the end of the period?" size="sm" description="Your assistant keeps working until the period ends. You can undo this any time before then." footer={<><Button variant="ghost" onClick={() => setCancelOpen(false)}>Keep my plan</Button><Button variant="danger" onClick={() => cancel(true)}>Cancel subscription</Button></>} />
    </>
  );
}
