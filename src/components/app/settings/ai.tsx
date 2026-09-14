"use client";

import * as React from "react";
import { Bot, RotateCcw, Send, Sparkles } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { Avatar, Badge, Card, CardBody, CardHeader, Field, Input, Select, Switch, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export interface AiConfig {
  enabled: boolean; agentName: string; tone: string; greetingTemplate: string; pricingGuidance: string | null; prohibitedClaims: string[];
  escalationRules: { onPricingQuestions: boolean; onEmergency: boolean; onComplaint: boolean; onUnknownQuestion: boolean; keywords: string[] };
  bookingRules: { aiCanProposeSlots: boolean; slotDurationMinutes: number; leadTimeHours: number; maxDaysOut: number; requireHumanConfirmation: boolean };
  qualificationQuestions: string[]; maxAiTurns: number; quietHoursStart: string | null; quietHoursEnd: string | null; respectQuietHours: boolean; allowedUrls: string[];
}

/** Minutes covered by a quiet window that may wrap past midnight (e.g. 21:00 → 07:00). */
function quietMinutes(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const a = toMin(start);
  const b = toMin(end);
  return b >= a ? b - a : 24 * 60 - a + b;
}
function quietHint(start: string | null, end: string | null): string {
  const m = quietMinutes(start, end);
  if (m === null) return "typical: 21:00 to 07:00";
  return `quiet for ${Math.round(m / 60)}h a day`;
}
function quietWarning(start: string | null, end: string | null): string | undefined {
  const m = quietMinutes(start, end);
  if (m !== null && m > 14 * 60) return "That silences follow-ups for most of the day. Quiet hours normally cover the night only, e.g. 21:00 to 07:00.";
  return undefined;
}

export function AiSettings({ canManage, embedded, onSaved }: { canManage: boolean; embedded?: boolean; onSaved?: () => void }) {
  const toast = useToast();
  const { data, refetch } = useApi<AiConfig>("/api/v1/ai");
  const [f, setF] = React.useState<AiConfig | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (data && !f) setF(data);
  }, [data, f]);
  if (!f) return <div className="skeleton h-64" />;
  const set = <K extends keyof AiConfig>(k: K, v: AiConfig[K]) => setF({ ...f, [k]: v });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f) return;
    setBusy(true);
    try {
      const { ...body } = f;
      await apiPatch("/api/v1/ai", { ...body, qualificationQuestions: f.qualificationQuestions.filter((q) => q.trim().length >= 3), prohibitedClaims: f.prohibitedClaims.filter(Boolean), allowedUrls: f.allowedUrls.filter(Boolean), escalationRules: { ...f.escalationRules, keywords: f.escalationRules.keywords.filter(Boolean) } });
      toast.success("Assistant settings saved");
      refetch();
      onSaved?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save", err instanceof ApiError ? Object.values(err.fieldErrors).flat()[0] : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <Card>
        <CardHeader title="Personality" description="How the assistant introduces itself and sounds." action={<div className="flex items-center gap-2 text-[13px]"><span>{f.enabled ? "On" : "Off"}</span><Switch checked={f.enabled} onChange={(v) => set("enabled", v)} disabled={!canManage} label="Assistant enabled" /></div>} />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Assistant name" htmlFor="ai-name"><Input id="ai-name" value={f.agentName} onChange={(e) => set("agentName", e.target.value)} disabled={!canManage} /></Field>
          <Field label="Tone" htmlFor="ai-tone"><Select id="ai-tone" value={f.tone} onChange={(e) => set("tone", e.target.value)} disabled={!canManage}><option value="FRIENDLY">Friendly</option><option value="PROFESSIONAL">Professional</option><option value="DIRECT">Direct</option><option value="WARM">Warm</option></Select></Field>
          <Field label="First text after a missed call" hint="{{firstName}} {{businessName}}" htmlFor="ai-greet" className="sm:col-span-2"><Textarea id="ai-greet" value={f.greetingTemplate} onChange={(e) => set("greetingTemplate", e.target.value)} className="min-h-[64px]" disabled={!canManage} /></Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="What it asks" description="Questions the assistant works through, one per message, to qualify the lead." />
        <CardBody className="space-y-2">
          {f.qualificationQuestions.map((q, i) => (
            <div key={i} className="flex gap-2"><Input value={q} onChange={(e) => set("qualificationQuestions", f.qualificationQuestions.map((x, j) => (j === i ? e.target.value : x)))} disabled={!canManage} aria-label={`Question ${i + 1}`} />{canManage ? <Button type="button" variant="ghost" size="icon" onClick={() => set("qualificationQuestions", f.qualificationQuestions.filter((_, j) => j !== i))} aria-label="Remove question">×</Button> : null}</div>
          ))}
          {canManage && f.qualificationQuestions.length < 10 ? <Button type="button" variant="ghost" size="sm" onClick={() => set("qualificationQuestions", [...f.qualificationQuestions, ""])}>+ Add question</Button> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Pricing and prohibited claims" description="The assistant can only quote ranges you enter here or in Knowledge → Pricing. Everything else gets handed to a person." />
        <CardBody className="space-y-4">
          <Field label="General pricing guidance" hint="optional" htmlFor="ai-pricing"><Textarea id="ai-pricing" value={f.pricingGuidance ?? ""} onChange={(e) => set("pricingGuidance", e.target.value || null)} placeholder="e.g. Diagnostic visits are $89–$129, waived with same-day repair. Repairs quoted on site." className="min-h-[64px]" disabled={!canManage} /></Field>
          <Field label="Never say" hint="one per line — added to the built-in list" htmlFor="ai-prohibited"><Textarea id="ai-prohibited" value={f.prohibitedClaims.join("\n")} onChange={(e) => set("prohibitedClaims", e.target.value.split("\n"))} placeholder="e.g. anything about our competitors" className="min-h-[56px]" disabled={!canManage} /></Field>
          <div className="rounded-xl bg-bg-subtle p-3 text-[12.5px] text-fg-muted">Always blocked, regardless of settings: made-up prices, guarantees, licenses or certifications, discounts, arrival-time promises, confirming appointments itself, collecting payment details.</div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="When to hand off to a person" />
        <CardBody className="space-y-3">
          {([["onEmergency", "Emergencies (gas smell, flooding, no heat/AC in extreme weather)"], ["onComplaint", "Complaints or upset customers"], ["onPricingQuestions", "Any pricing question (even when guidance exists)"], ["onUnknownQuestion", "Questions outside the knowledge base"]] as const).map(([k, label]) => (
            <label key={k} className="flex items-center justify-between text-[13.5px]"><span>{label}</span><Switch checked={f.escalationRules[k]} onChange={(v) => set("escalationRules", { ...f.escalationRules, [k]: v })} disabled={!canManage} label={label} /></label>
          ))}
          <Field label="Keywords that always escalate" hint="comma separated" htmlFor="ai-kw"><Input id="ai-kw" value={f.escalationRules.keywords.join(", ")} onChange={(e) => set("escalationRules", { ...f.escalationRules, keywords: e.target.value.split(",").map((s) => s.trim()) })} placeholder="lawyer, refund, warranty claim" disabled={!canManage} /></Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Booking" description="The assistant proposes windows from your business hours. Requests stay pending until your team confirms." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-[13.5px] sm:col-span-2"><span>Assistant may propose appointment times</span><Switch checked={f.bookingRules.aiCanProposeSlots} onChange={(v) => set("bookingRules", { ...f.bookingRules, aiCanProposeSlots: v })} disabled={!canManage} label="Propose slots" /></label>
          <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-[13.5px] sm:col-span-2"><span>Require a person to confirm before the customer is told it is booked <Badge tone="signal" className="ml-1">recommended</Badge></span><Switch checked={f.bookingRules.requireHumanConfirmation} onChange={(v) => set("bookingRules", { ...f.bookingRules, requireHumanConfirmation: v })} disabled={!canManage} label="Require confirmation" /></label>
          <Field label="Visit length" htmlFor="ai-slot"><Select id="ai-slot" value={f.bookingRules.slotDurationMinutes} onChange={(e) => set("bookingRules", { ...f.bookingRules, slotDurationMinutes: Number(e.target.value) })} disabled={!canManage}>{[60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m / 60} hour{m > 60 ? "s" : ""}</option>)}</Select></Field>
          <Field label="Earliest slot offered" htmlFor="ai-lead"><Select id="ai-lead" value={f.bookingRules.leadTimeHours} onChange={(e) => set("bookingRules", { ...f.bookingRules, leadTimeHours: Number(e.target.value) })} disabled={!canManage}>{[2, 4, 12, 24, 48].map((h) => <option key={h} value={h}>{h} hours out</option>)}</Select></Field>
          <Field label="How far ahead" htmlFor="ai-days"><Select id="ai-days" value={f.bookingRules.maxDaysOut} onChange={(e) => set("bookingRules", { ...f.bookingRules, maxDaysOut: Number(e.target.value) })} disabled={!canManage}>{[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}</Select></Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Limits and quiet hours" description="Cost and courtesy controls." />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="Max assistant replies per conversation" htmlFor="ai-turns"><Input id="ai-turns" type="number" min={1} max={100} value={f.maxAiTurns} onChange={(e) => set("maxAiTurns", Number(e.target.value))} disabled={!canManage} /></Field>
          <Field label="Quiet hours start" htmlFor="ai-qs"><Input id="ai-qs" type="time" value={f.quietHoursStart ?? ""} onChange={(e) => set("quietHoursStart", e.target.value || null)} disabled={!canManage} /></Field>
          <Field label="Quiet hours end" htmlFor="ai-qe" hint={quietHint(f.quietHoursStart, f.quietHoursEnd)} error={quietWarning(f.quietHoursStart, f.quietHoursEnd)}><Input id="ai-qe" type="time" value={f.quietHoursEnd ?? ""} onChange={(e) => set("quietHoursEnd", e.target.value || null)} disabled={!canManage} /></Field>
          <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-[13.5px] sm:col-span-3"><span>Hold automated texts during quiet hours (missed-call replies still go out — the customer just texted you)</span><Switch checked={f.respectQuietHours} onChange={(v) => set("respectQuietHours", v)} disabled={!canManage} label="Respect quiet hours" /></label>
          <Field label="Links the assistant may share" hint="https only, comma separated" htmlFor="ai-urls" className="sm:col-span-3"><Input id="ai-urls" value={f.allowedUrls.join(", ")} onChange={(e) => set("allowedUrls", e.target.value.split(",").map((s) => s.trim()))} placeholder="https://yourbusiness.com/book" disabled={!canManage} /></Field>
        </CardBody>
      </Card>
      {canManage ? <Button type="submit" loading={busy}>{embedded ? "Save and continue" : "Save assistant settings"}</Button> : null}
    </form>
  );
}

/* ---------------------------------------------------------------- Sandbox */
interface SandboxMessage { id: string; direction: string; sender: string; body: string; createdAt: string }
export function AiSandbox({ compact }: { compact?: boolean }) {
  const toast = useToast();
  const [messages, setMessages] = React.useState<SandboxMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [state, setState] = React.useState<{ handler?: string; handoffReason?: string | null; lead?: { status: string; details: Record<string, string> } | null }>({});
  const bottom = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send(e?: React.FormEvent, text?: string, reset = false) {
    e?.preventDefault();
    const msg = text ?? input;
    if (!msg.trim()) return;
    setInput("");
    setBusy(true);
    try {
      const r = await apiPost<{ messages: SandboxMessage[]; handler: string; handoffReason: string | null; lead: { status: string; details: Record<string, string> } | null }>("/api/v1/ai/test", { message: msg, reset });
      setMessages(r.messages);
      setState({ handler: r.handler, handoffReason: r.handoffReason, lead: r.lead });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Sandbox failed");
    } finally {
      setBusy(false);
    }
  }
  const starters = ["My AC stopped working this morning", "How much do you charge for a service call?", "Water is leaking from my ceiling right now", "Do you do work in Round Rock?"];

  return (
    <Card className={cn("flex flex-col", compact ? "h-[520px]" : "h-[600px]")}>
      <CardHeader title="Test conversation" description="Play the customer. This uses your real configuration but never sends a text." action={<Button size="sm" variant="ghost" onClick={() => { setMessages([]); setState({}); send(undefined, "Hi, I called earlier", true); }}><RotateCcw className="h-3.5 w-3.5" /> Reset</Button>} />
      <div className="flex-1 space-y-3 overflow-y-auto px-5 scrollbar-thin">
        {!messages.length ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-signal-soft text-signal-strong"><Bot className="h-6 w-6" /></span>
            <p className="text-sm text-fg-muted">Try one of these, or type anything a customer might text.</p>
            <div className="flex flex-wrap justify-center gap-1.5">{starters.map((s) => <button key={s} onClick={() => send(undefined, s)} className="rounded-full border border-border px-3 py-1 text-[12.5px] hover:border-border-strong hover:bg-bg-subtle">{s}</button>)}</div>
          </div>
        ) : messages.map((m) => {
          const mine = m.direction === "INBOUND";
          return (
            <div key={m.id} className={cn("flex gap-2", mine ? "justify-end" : "justify-start")}>
              {!mine ? <Avatar tone="ai" size={28} className="mt-auto" /> : null}
              <div className={cn("max-w-[80%] rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed", mine ? "bg-fg text-bg-elevated" : "bg-gradient-to-br from-signal to-signal-strong text-white")}>{m.body}</div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      <div className="border-t border-border p-3">
        {state.handler === "HUMAN" ? <p className="mb-2 rounded-lg bg-amber-soft/60 px-3 py-1.5 text-[12.5px]"><Sparkles className="mr-1 inline h-3.5 w-3.5 text-amber" /> Handed to a person: {state.handoffReason}. In production your team would be notified now.</p> : null}
        {state.lead ? <p className="mb-2 text-[12px] text-fg-subtle">Lead status: <span className="font-medium text-fg">{state.lead.status.toLowerCase().replace("_", " ")}</span>{Object.entries(state.lead.details).filter(([k]) => k !== "proposedSlots").map(([k, v]) => <span key={k}> · {k}: {v}</span>)}</p> : null}
        <form onSubmit={send} className="flex gap-2"><Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Type as the customer…" aria-label="Customer message" disabled={busy} /><Button type="submit" loading={busy} disabled={!input.trim()} aria-label="Send"><Send className="h-4 w-4" /></Button></form>
      </div>
    </Card>
  );
}
