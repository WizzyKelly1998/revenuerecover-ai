"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, PartyPopper, Rocket } from "lucide-react";
import { apiPatch, ApiError } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { cn } from "@/lib/utils";
import { Card, CardBody, Field, Input, Select, Switch, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { INDUSTRIES, TIMEZONES, type Org } from "./settings/business";
import { PhoneSettings } from "./settings/phone";
import { AiSandbox, AiSettings } from "./settings/ai";
import { KnowledgeSettings } from "./settings/knowledge";

const STEPS = ["Welcome", "Business", "Services", "Service area", "Hours", "Assistant", "Phone", "Texting", "Knowledge", "Test", "Go live"];

export function OnboardingWizard({ initialStep, orgName, firstName }: { initialStep: number; orgName: string; firstName: string }) {
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = React.useState(Math.min(initialStep, STEPS.length - 1));
  const { data: org, refetch } = useApi<Org>("/api/v1/organization");
  const [busy, setBusy] = React.useState(false);

  async function persistStep(next: number, patch: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      await apiPatch("/api/v1/organization", { ...patch, onboardingStep: next });
      setStep(next);
      refetch();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save", err instanceof ApiError ? Object.values(err.fieldErrors).flat()[0] : undefined);
    } finally {
      setBusy(false);
    }
  }
  async function finish() {
    await persistStep(STEPS.length - 1, { onboardingCompleted: true });
    toast.success("You are live", "Missed calls will now be texted back automatically.");
    router.push("/app");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-[920px]">
      <ol className="mb-6 flex items-center gap-1 overflow-x-auto pb-1" aria-label="Setup progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-1">
            <button type="button" onClick={() => i < step && setStep(i)} disabled={i > step} className={cn("flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap", i === step ? "bg-fg text-bg-elevated" : i < step ? "bg-signal-soft text-signal-strong" : "bg-bg-subtle text-fg-subtle")}>
              {i < step ? <Check className="h-3 w-3" /> : <span className="tnum">{i + 1}</span>} {s}
            </button>
            {i < STEPS.length - 1 ? <span className="h-px w-3 bg-border" /> : null}
          </li>
        ))}
      </ol>

      {step === 0 ? (
        <Card className="overflow-hidden">
          <div className="bg-gradient-to-br from-ink to-ink-3 px-8 py-10 text-ink-fg">
            <p className="text-[12px] font-medium uppercase tracking-[0.14em] text-ink-fg-muted">Welcome, {firstName}</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-[-0.02em]">Let&apos;s get {orgName} answering every call.</h2>
            <p className="mt-3 max-w-xl text-[15px] text-ink-fg-muted">Ten short steps. Nothing goes live until the last one, and you can change any of it later in Settings.</p>
          </div>
          <CardBody className="grid gap-3 pt-5 sm:grid-cols-3">
            {[["Ring first, then text", "Your phone rings as usual. Only when nobody picks up does the assistant text the caller back — within seconds."], ["Qualify, never promise", "It asks what they need, where, and how soon. It never quotes prices you have not approved or confirms a booking on its own."], ["You stay in control", "Take over any conversation with one tap. Emergencies and complaints come straight to you."]].map(([t, d]) => (
              <div key={t} className="rounded-xl border border-border p-4"><p className="text-[14px] font-semibold">{t}</p><p className="mt-1 text-[13px] text-fg-muted">{d}</p></div>
            ))}
            <div className="sm:col-span-3"><Button size="lg" onClick={() => persistStep(1)} loading={busy}>Start setup <ArrowRight className="h-4 w-4" /></Button></div>
          </CardBody>
        </Card>
      ) : null}

      {step === 1 && org ? <BusinessStep org={org} busy={busy} onNext={(patch) => persistStep(2, patch)} /> : null}
      {step === 2 ? <ServicesStep busy={busy} onNext={() => persistStep(3)} /> : null}
      {step === 3 && org ? <AreaStep org={org} busy={busy} onNext={(patch) => persistStep(4, patch)} /> : null}
      {step === 4 && org ? <HoursStep org={org} busy={busy} onNext={(patch) => persistStep(5, patch)} /> : null}
      {step === 5 ? <StepShell title="Assistant personality" description="Name it, pick a tone, and decide when it should hand off to you."><AiSettings canManage embedded onSaved={() => persistStep(6)} /></StepShell> : null}
      {step === 6 ? <StepShell title="Connect your business number" description="Calls forward to your phone; missed ones get a text. You can skip this and connect later."><PhoneSettings canManage embedded onConnected={() => persistStep(7)} /><div className="mt-4"><Button variant="ghost" onClick={() => persistStep(7)}>Skip for now</Button></div></StepShell> : null}
      {step === 7 ? <TextingStep busy={busy} onNext={() => persistStep(8)} /> : null}
      {step === 8 ? <StepShell title="Teach it your business" description="Add a couple of pricing ranges and FAQs. The assistant only ever answers from this."><KnowledgeSettings canManage embedded /><div className="mt-4 flex gap-2"><Button onClick={() => persistStep(9)} loading={busy}>Continue <ArrowRight className="h-4 w-4" /></Button></div></StepShell> : null}
      {step === 9 ? <StepShell title="Try it yourself" description="Text the assistant as if you were a customer. Adjust anything in the previous steps until it sounds right."><AiSandbox /><div className="mt-4"><Button onClick={() => persistStep(10)} loading={busy}>Looks good <ArrowRight className="h-4 w-4" /></Button></div></StepShell> : null}
      {step === 10 ? (
        <Card>
          <CardBody className="flex flex-col items-center py-12 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-signal-soft text-signal-strong"><Rocket className="h-7 w-7" /></span>
            <h2 className="mt-4 text-2xl font-semibold tracking-[-0.02em]">Ready to go live</h2>
            <p className="mt-2 max-w-md text-sm text-fg-muted">Once live, every missed call to your business number gets a text within seconds and a follow-up sequence if they go quiet. Automations are on; you can tune them any time.</p>
            <div className="mt-6 flex gap-2"><Button size="lg" variant="signal" onClick={finish} loading={busy}><PartyPopper className="h-4 w-4" /> Go live</Button><Button size="lg" variant="ghost" onClick={() => setStep(9)}>Back</Button></div>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function StepShell({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-xl font-semibold tracking-[-0.02em]">{title}</h2>
      <p className="mb-4 mt-1 text-sm text-fg-muted">{description}</p>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

function BusinessStep({ org, busy, onNext }: { org: Org; busy: boolean; onNext: (p: Record<string, unknown>) => void }) {
  const [f, setF] = React.useState({ name: org.name, industry: org.industry, website: org.website ?? "", forwardingPhone: org.forwardingPhone ?? "", city: org.city ?? "", state: org.state ?? "", timezone: org.timezone });
  return (
    <StepShell title="About your business" description="The assistant introduces itself with this name.">
      <Card><CardBody className="grid gap-4 pt-5 sm:grid-cols-2">
        <Field label="Business name" htmlFor="ob-name"><Input id="ob-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Industry" htmlFor="ob-ind"><Select id="ob-ind" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })}>{INDUSTRIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Your mobile (calls forward here)" htmlFor="ob-fwd"><Input id="ob-fwd" type="tel" value={f.forwardingPhone} onChange={(e) => setF({ ...f, forwardingPhone: e.target.value })} placeholder="(512) 555-0100" /></Field>
        <Field label="Website" hint="optional" htmlFor="ob-web"><Input id="ob-web" type="url" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="https://" /></Field>
        <Field label="City" htmlFor="ob-city"><Input id="ob-city" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-4"><Field label="State" htmlFor="ob-state"><Input id="ob-state" value={f.state} maxLength={2} onChange={(e) => setF({ ...f, state: e.target.value.toUpperCase() })} /></Field><Field label="Time zone" htmlFor="ob-tz"><Select id="ob-tz" value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })}>{TIMEZONES.map((t) => <option key={t} value={t}>{t.replace("America/", "").replace("_", " ")}</option>)}</Select></Field></div>
        <div className="sm:col-span-2"><Button onClick={() => onNext({ name: f.name, industry: f.industry, website: f.website || null, forwardingPhone: f.forwardingPhone || null, city: f.city || null, state: f.state || null, timezone: f.timezone })} loading={busy}>Continue <ArrowRight className="h-4 w-4" /></Button></div>
      </CardBody></Card>
    </StepShell>
  );
}

function ServicesStep({ busy, onNext }: { busy: boolean; onNext: () => void }) {
  return (
    <StepShell title="What you do" description="List your services so the assistant can recognise what a caller needs. Add pricing ranges only if you want them quoted.">
      <KnowledgeSettings canManage embedded />
      <Button onClick={onNext} loading={busy}>Continue <ArrowRight className="h-4 w-4" /></Button>
    </StepShell>
  );
}

function AreaStep({ org, busy, onNext }: { org: Org; busy: boolean; onNext: (p: Record<string, unknown>) => void }) {
  const [f, setF] = React.useState({ radius: org.serviceArea?.radiusMiles ? String(org.serviceArea.radiusMiles) : "30", cities: org.serviceArea?.cities?.join(", ") ?? "", zips: org.serviceArea?.zipCodes?.join(", ") ?? "" });
  return (
    <StepShell title="Where you work" description="The assistant collects the address and tells customers your team will confirm coverage — it never turns anyone away on its own.">
      <Card><CardBody className="grid gap-4 pt-5 sm:grid-cols-3">
        <Field label="Radius (miles)" htmlFor="oa-radius"><Input id="oa-radius" type="number" min={1} value={f.radius} onChange={(e) => setF({ ...f, radius: e.target.value })} /></Field>
        <Field label="Cities" hint="comma separated" htmlFor="oa-cities"><Input id="oa-cities" value={f.cities} onChange={(e) => setF({ ...f, cities: e.target.value })} placeholder="Austin, Round Rock" /></Field>
        <Field label="ZIP codes" hint="optional" htmlFor="oa-zips"><Input id="oa-zips" value={f.zips} onChange={(e) => setF({ ...f, zips: e.target.value })} /></Field>
        <div className="sm:col-span-3"><Button onClick={() => onNext({ serviceArea: { radiusMiles: f.radius ? Number(f.radius) : undefined, cities: f.cities ? f.cities.split(",").map((s) => s.trim()).filter(Boolean) : undefined, zipCodes: f.zips ? f.zips.split(",").map((s) => s.trim()).filter(Boolean) : undefined } })} loading={busy}>Continue <ArrowRight className="h-4 w-4" /></Button></div>
      </CardBody></Card>
    </StepShell>
  );
}

type Hours = NonNullable<Org["businessHours"]>;
function HoursStep({ org, busy, onNext }: { org: Org; busy: boolean; onNext: (p: Record<string, unknown>) => void }) {
  const [hours, setHours] = React.useState<Hours>(org.businessHours ?? ({ mon: { open: "08:00", close: "17:00", closed: false }, tue: { open: "08:00", close: "17:00", closed: false }, wed: { open: "08:00", close: "17:00", closed: false }, thu: { open: "08:00", close: "17:00", closed: false }, fri: { open: "08:00", close: "17:00", closed: false }, sat: { open: "09:00", close: "13:00", closed: true }, sun: { open: "09:00", close: "13:00", closed: true } } as Hours));
  const [emergency, setEmergency] = React.useState(org.emergencyAvailable);
  const days: Array<[keyof Hours, string]> = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
  return (
    <StepShell title="Business hours" description="Used for appointment windows and quiet hours. Missed-call texts still go out after hours — the customer just texted you.">
      <Card><CardBody className="space-y-2 pt-5">
        {days.map(([k, l]) => (
          <div key={k} className="flex flex-wrap items-center gap-3 text-[13.5px]">
            <span className="w-10 font-medium">{l}</span>
            <Switch checked={!hours[k].closed} onChange={(v) => setHours({ ...hours, [k]: { ...hours[k], closed: !v } })} label={`${l} open`} />
            <Input type="time" value={hours[k].open} disabled={hours[k].closed} onChange={(e) => setHours({ ...hours, [k]: { ...hours[k], open: e.target.value } })} className="h-8 w-28 text-[13px]" aria-label={`${l} opens`} />
            <span className="text-fg-subtle">to</span>
            <Input type="time" value={hours[k].close} disabled={hours[k].closed} onChange={(e) => setHours({ ...hours, [k]: { ...hours[k], close: e.target.value } })} className="h-8 w-28 text-[13px]" aria-label={`${l} closes`} />
          </div>
        ))}
        <label className="mt-2 flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-[13.5px]"><span>We offer emergency service outside these hours</span><Switch checked={emergency} onChange={setEmergency} label="Emergency service" /></label>
        <div className="pt-2"><Button onClick={() => onNext({ businessHours: hours, emergencyAvailable: emergency })} loading={busy}>Continue <ArrowRight className="h-4 w-4" /></Button></div>
      </CardBody></Card>
    </StepShell>
  );
}

function TextingStep({ busy, onNext }: { busy: boolean; onNext: () => void }) {
  return (
    <StepShell title="Texting compliance" description="Business texting in the U.S. has rules. Here is what the platform does and what is on you.">
      <Card><CardBody className="space-y-3 pt-5 text-[13.5px]">
        <p><span className="font-semibold">Handled for you:</span> STOP/UNSUBSCRIBE opt-outs are honoured instantly and permanently; consent source and time are stored on every contact; quiet hours hold automated follow-ups; every message is logged.</p>
        <p><span className="font-semibold">Needs you (once):</span> register your business and this messaging use case for A2P 10DLC through your Twilio account. Unregistered numbers get filtered by carriers. Your deployment operator has the steps in docs/TWILIO.md.</p>
        <p><span className="font-semibold">Legal review:</span> TCPA and state privacy law depend on your situation. The platform gives you the controls; it does not certify compliance.</p>
        <Textarea readOnly value="Sample disclosure for your website or voicemail: “By calling or texting this number you agree to receive text messages from us about your request. Reply STOP to opt out.”" className="min-h-[72px] bg-bg-subtle" aria-label="Sample disclosure" />
        <Button onClick={onNext} loading={busy}>I understand <ArrowRight className="h-4 w-4" /></Button>
      </CardBody></Card>
    </StepShell>
  );
}
