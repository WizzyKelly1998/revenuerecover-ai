"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Sparkles } from "lucide-react";
import { apiPost, ApiError } from "@/lib/client/api";
import { Card, CardBody, Field, Input, Select } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { Logo } from "@/components/marketing/logo";
import { INDUSTRIES, TIMEZONES } from "./settings/business";

export function CreateBusiness({ demoEnabled, hasOrganizations }: { demoEnabled: boolean; hasOrganizations: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = React.useState({ name: "", industry: "HVAC", forwardingPhone: "", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Chicago" });
  const [busy, setBusy] = React.useState<"create" | "demo" | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy("create");
    setErrors({});
    try {
      await apiPost("/api/v1/organizations", { name: f.name, industry: f.industry, forwardingPhone: f.forwardingPhone || undefined, timezone: TIMEZONES.includes(f.timezone) ? f.timezone : "America/Chicago" });
      router.push("/app/onboarding");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        toast.error(err.message);
      }
      setBusy(null);
    }
  }
  async function demo() {
    setBusy("demo");
    try {
      await apiPost("/api/v1/demo", {});
      router.push("/app");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create demo");
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-12">
      <div className="mb-6 flex items-center gap-2"><Logo /><span className="font-semibold">RevenueRecover</span></div>
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">{hasOrganizations ? "Add another business" : "Set up your business"}</h1>
      <p className="mt-1 text-sm text-fg-muted">Each business gets its own numbers, assistant, team and billing.</p>
      <Card className="mt-6">
        <CardBody className="pt-5">
          <form onSubmit={create} className="space-y-4">
            <Field label="Business name" htmlFor="cb-name" error={errors.name?.[0]}><Input id="cb-name" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Hill Country Air & Plumbing" autoFocus /></Field>
            <Field label="Industry" htmlFor="cb-ind"><Select id="cb-ind" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })}>{INDUSTRIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
            <Field label="Phone that should ring" hint="optional now" htmlFor="cb-phone" error={errors.forwardingPhone?.[0]}><Input id="cb-phone" type="tel" value={f.forwardingPhone} onChange={(e) => setF({ ...f, forwardingPhone: e.target.value })} placeholder="(512) 555-0100" /></Field>
            <Button type="submit" size="lg" className="w-full" loading={busy === "create"}>Create business <ArrowRight className="h-4 w-4" /></Button>
          </form>
        </CardBody>
      </Card>
      {demoEnabled ? (
        <button onClick={demo} disabled={busy !== null} className="mt-4 flex items-center gap-3 rounded-2xl border border-dashed border-border-strong p-4 text-left hover:bg-bg-elevated">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-soft text-violet"><Sparkles className="h-5 w-5" /></span>
          <span><span className="block text-[14px] font-semibold">{busy === "demo" ? "Building your demo…" : "Explore a demo workspace first"}</span><span className="block text-[12.5px] text-fg-muted">A sample HVAC company with real-looking history. Nothing is sent to real phones.</span></span>
        </button>
      ) : null}
    </div>
  );
}
