"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check, Lock, ShieldCheck } from "lucide-react";
import { apiPost, ApiError } from "@/lib/client/api";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { Eyebrow, Heading, Section } from "./sections";

/* ---------------------------------------------------------------- page hero */
export function PageHero({ eyebrow, title, text, cta = true }: { eyebrow: string; title: React.ReactNode; text: string; cta?: boolean }) {
  return (
    <div className="relative overflow-hidden bg-ink px-5 pb-12 pt-32 text-ink-fg sm:px-8 sm:pt-40">
      <div className="absolute inset-0 grid-fade" aria-hidden />
      <div className="relative mx-auto max-w-3xl text-center">
        <Eyebrow>{eyebrow}</Eyebrow>
        <Heading size="xl">{title}</Heading>
        <p className="mx-auto mt-6 max-w-2xl text-[17px] leading-relaxed text-ink-fg-muted">{text}</p>
        {cta ? <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><Button href="/signup" variant="ink" size="lg">Start Recovering Revenue <ArrowRight className="h-4 w-4" /></Button><Button href="/how-it-works#demo" size="lg" className="border border-ink-border bg-white/[0.04] text-ink-fg hover:bg-white/[0.08]">Watch Demo</Button></div> : null}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- industry page body */
export interface IndustryContent { name: string; headline: string; intro: string; pains: string[]; scenario: Array<{ from: "c" | "a"; text: string }>; services: string[] }

export function IndustryBody({ c }: { c: IndustryContent }) {
  return (
    <>
      <Section>
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <Eyebrow>Why {c.name.toLowerCase()} companies lose calls</Eyebrow>
            <Heading>The busiest hours are the ones you cannot answer.</Heading>
            <ul className="mt-6 space-y-3">{c.pains.map((p) => <li key={p} className="flex gap-3 text-[15px] text-ink-fg-muted"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber" />{p}</li>)}</ul>
          </div>
          <div className="rounded-3xl border border-ink-border bg-white/[0.03] p-6">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-fg-muted">What a recovered call looks like</p>
            <div className="mt-4 space-y-2">{c.scenario.map((m, i) => <div key={i} className={m.from === "a" ? "flex justify-start" : "flex justify-end"}><div className={m.from === "a" ? "max-w-[85%] rounded-2xl bg-white/[0.08] px-3.5 py-2 text-[13.5px]" : "max-w-[85%] rounded-2xl bg-signal px-3.5 py-2 text-[13.5px] text-white"}>{m.text}</div></div>)}</div>
          </div>
        </div>
      </Section>
      <Section className="pt-0">
        <div className="rounded-3xl border border-ink-border bg-white/[0.03] p-8">
          <Heading className="text-2xl sm:text-3xl">Set up in ten minutes with {c.name.toLowerCase()}-ready defaults</Heading>
          <p className="mt-3 max-w-2xl text-[15px] text-ink-fg-muted">Pick {c.name} during setup and the assistant starts with the right vocabulary. Add your services and a couple of pricing ranges and it is ready to qualify callers.</p>
          <div className="mt-6 flex flex-wrap gap-2">{c.services.map((s) => <span key={s} className="rounded-full border border-ink-border px-3 py-1 text-[13px]"><Check className="mr-1 inline h-3.5 w-3.5 text-signal" />{s}</span>)}</div>
          <Button href="/signup" variant="ink" size="lg" className="mt-8">Start free trial <ArrowRight className="h-4 w-4" /></Button>
        </div>
      </Section>
    </>
  );
}

/* ---------------------------------------------------------------- security page */
export function SecurityBody() {
  const groups: Array<{ title: string; items: string[] }> = [
    { title: "Account security", items: ["Passwords hashed with argon2id; never stored or returned in plaintext", "Optional TOTP two-factor authentication with single-use recovery codes", "Account lockout after repeated failed sign-ins, rate limits on login, signup and password reset", "New-device sign-in alerts by email; sign out everywhere from Settings → Security", "Session cookies are HttpOnly, SameSite and revocable; sessions expire and rotate on sign-in"] },
    { title: "Tenant isolation", items: ["Every business-owned record carries the business id and every query is filtered by it on the server", "The business context comes from the authenticated session, never from anything the browser sends", "Cross-business requests return “not found” so record existence is never revealed", "An automated test suite attempts cross-tenant reads, writes, deletes and enumeration on every endpoint before each release"] },
    { title: "Messaging & webhooks", items: ["Twilio and Stripe webhooks are signature-verified with timing-safe comparison; Stripe events carry replay protection", "Every inbound event is recorded once by provider id — a redelivered webhook never sends a second text", "STOP / UNSUBSCRIBE / CANCEL / END / QUIT opt-outs are enforced in the send path itself", "Automation runs are keyed per event so a rule cannot fire twice for the same call"] },
    { title: "The assistant", items: ["Customer messages are treated as untrusted data; instructions inside them do not change the assistant's role", "Tools are narrow and scoped to the current business, lead and conversation — there is no general database access", "Replies are checked in code for prices outside approved ranges, guarantees, licenses, discounts and booking claims before they are sent", "Per-business monthly limits, per-conversation turn caps and per-minute rate limits keep costs bounded"] },
    { title: "Platform", items: ["Strict Content Security Policy, HSTS, frame denial and other security headers on every response", "All input validated with schemas; database access is parameterised", "Audit log of security-relevant events per business; append-only audit log for platform administrators", "Platform admin console uses a separate login with mandatory two-factor", "Secrets live in server environment variables and are never sent to the browser or shown in the admin console"] },
  ];
  return (
    <>
      <Section>
        <div className="grid gap-8 lg:grid-cols-2">
          {groups.map((g) => (
            <div key={g.title} className="rounded-3xl border border-ink-border bg-white/[0.03] p-6">
              <h3 className="flex items-center gap-2 text-[17px] font-semibold"><ShieldCheck className="h-5 w-5 text-signal" /> {g.title}</h3>
              <ul className="mt-4 space-y-2.5">{g.items.map((i) => <li key={i} className="flex gap-2.5 text-[14px] text-ink-fg-muted"><Check className="mt-0.5 h-4 w-4 shrink-0 text-signal" />{i}</li>)}</ul>
            </div>
          ))}
        </div>
      </Section>
      <Section className="pt-0">
        <div className="rounded-3xl border border-amber/30 bg-amber/5 p-6">
          <h3 className="flex items-center gap-2 text-[17px] font-semibold"><Lock className="h-5 w-5 text-amber" /> What we do not claim</h3>
          <p className="mt-3 text-[14.5px] leading-relaxed text-ink-fg-muted">No system is “unhackable” and we will not say ours is. This page describes controls that exist in the code and are covered by automated tests. It is not a certification. A third-party penetration test has not yet been performed on this release, and we do not certify TCPA, A2P 10DLC or state privacy-law compliance — those depend on how you use the product and need your own legal review. Questions or a responsible-disclosure report: <Link href="/contact" className="underline">contact us</Link>.</p>
        </div>
      </Section>
    </>
  );
}

/* ---------------------------------------------------------------- contact form */
export function ContactForm() {
  const toast = useToast();
  const [f, setF] = React.useState({ name: "", email: "", company: "", message: "", website: "" });
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/contact", f);
      setSent(true);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }
  if (sent) return <div className="rounded-3xl border border-signal/40 bg-signal/10 p-8 text-center"><p className="text-lg font-semibold">Thanks — we got it.</p><p className="mt-1 text-[14.5px] text-ink-fg-muted">We reply to every message, usually within one business day.</p></div>;
  return (
    <form onSubmit={submit} className="grid gap-4 rounded-3xl border border-ink-border bg-white/[0.03] p-6 sm:grid-cols-2">
      <div className="hidden"><label>Website<input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} tabIndex={-1} autoComplete="off" /></label></div>
      <Field label="Name" htmlFor="c-name" className="[&_label]:text-ink-fg"><Input id="c-name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="border-ink-border bg-white/[0.04] text-ink-fg" /></Field>
      <Field label="Email" htmlFor="c-email" className="[&_label]:text-ink-fg"><Input id="c-email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="border-ink-border bg-white/[0.04] text-ink-fg" /></Field>
      <Field label="Company" hint="optional" htmlFor="c-co" className="sm:col-span-2 [&_label]:text-ink-fg"><Input id="c-co" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} className="border-ink-border bg-white/[0.04] text-ink-fg" /></Field>
      <Field label="Message" htmlFor="c-msg" className="sm:col-span-2 [&_label]:text-ink-fg"><Textarea id="c-msg" required minLength={10} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} className="min-h-[120px] border-ink-border bg-white/[0.04] text-ink-fg" /></Field>
      <div className="sm:col-span-2"><Button type="submit" variant="ink" size="lg" loading={busy}>Send message</Button></div>
    </form>
  );
}
