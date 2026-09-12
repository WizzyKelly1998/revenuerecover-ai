"use client";

import * as React from "react";
import Link from "next/link";
import { motion, useInView, useReducedMotion } from "motion/react";
import { ArrowRight, Bot, CalendarCheck, Check, ChevronDown, DollarSign, Hand, MessageSquareText, PhoneMissed, ShieldCheck, Sparkles, Workflow, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { HeroCanvas } from "@/components/three/hero-canvas";
import { FAQS } from "@/lib/marketing/content";
export { FAQS };

/* -------------------------------------------------------------------------- helpers */
export function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });
  const reduced = useReducedMotion();
  return (
    <motion.div ref={ref} className={className} initial={reduced ? false : { opacity: 0, y: 18 }} animate={inView || reduced ? { opacity: 1, y: 0 } : undefined} transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  );
}

export function Section({ children, className, id, dark = true }: { children: React.ReactNode; className?: string; id?: string; dark?: boolean }) {
  return (
    <section id={id} className={cn("relative px-5 py-20 sm:px-8 sm:py-28", dark ? "bg-ink text-ink-fg" : "bg-bg text-fg", className)}>
      <div className="mx-auto max-w-7xl">{children}</div>
    </section>
  );
}

export function Eyebrow({ children, tone = "signal" }: { children: React.ReactNode; tone?: "signal" | "muted" }) {
  return <p className={cn("mb-3 text-[12px] font-semibold uppercase tracking-[0.16em]", tone === "signal" ? "text-signal" : "text-ink-fg-muted")}>{children}</p>;
}

export function Heading({ children, className, size = "lg" }: { children: React.ReactNode; className?: string; size?: "lg" | "xl" }) {
  return <h2 className={cn("font-semibold tracking-[-0.025em]", size === "xl" ? "text-4xl sm:text-5xl lg:text-6xl" : "text-3xl sm:text-4xl", className)}>{children}</h2>;
}

/* -------------------------------------------------------------------------- hero */
export function Hero() {
  return (
    <div className="relative overflow-hidden bg-ink text-ink-fg">
      <div className="absolute inset-0 grid-fade" aria-hidden />
      <div className="absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-signal/10 blur-[120px]" aria-hidden />
      <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-5 pb-16 pt-32 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:pb-24 lg:pt-40">
        <div>
          <Reveal>
            <span className="inline-flex items-center gap-2 rounded-full border border-ink-border bg-white/[0.04] px-3 py-1 text-[12.5px] font-medium text-ink-fg-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-signal animate-pulse-soft" /> Built for U.S. home-service companies
            </span>
          </Reveal>
          <Reveal delay={0.05}>
            <h1 className="mt-5 text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-6xl lg:text-[64px]">
              Turn missed calls into <span className="text-gradient">booked customers.</span>
            </h1>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-fg-muted sm:text-lg">
              When your crew cannot pick up, RevenueRecover texts the caller back in seconds, finds out what they need, and gets them on the calendar — while you stay in control of every promise.
            </p>
          </Reveal>
          <Reveal delay={0.15}>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button href="/signup" variant="ink" size="lg">Start Recovering Revenue <ArrowRight className="h-4 w-4" /></Button>
              <Button href="/how-it-works#demo" size="lg" className="border border-ink-border bg-white/[0.04] text-ink-fg hover:bg-white/[0.08]">Watch Demo</Button>
            </div>
            <p className="mt-4 text-[13px] text-ink-fg-muted">14-day free trial · No card required · Your phone still rings first</p>
          </Reveal>
        </div>
        <Reveal delay={0.2} className="relative">
          <div className="relative aspect-[4/3] w-full lg:aspect-square">
            <HeroCanvas className="absolute inset-0" />
            <HeroCards />
          </div>
        </Reveal>
      </div>
    </div>
  );
}

function HeroCards() {
  const reduced = useReducedMotion();
  const anim = (delay: number) => (reduced ? {} : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { delay, duration: 0.7 } });
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <motion.div {...anim(0.6)} className="absolute left-0 top-[12%] glass-ink w-[210px] rounded-2xl p-3 shadow-lg animate-float">
        <div className="flex items-center gap-2 text-[12px] text-ink-fg-muted"><PhoneMissed className="h-3.5 w-3.5 text-amber" /> Missed call · 2:14 PM</div>
        <p className="mt-1 text-[13.5px] font-medium">(512) 555-0142</p>
        <p className="text-[12px] text-ink-fg-muted">Text-back sent in 3s</p>
      </motion.div>
      <motion.div {...anim(1.1)} className="absolute right-0 top-[8%] glass-ink w-[230px] rounded-2xl p-3 shadow-lg animate-float [animation-delay:1.5s]">
        <div className="flex items-center gap-2 text-[12px] text-ink-fg-muted"><Bot className="h-3.5 w-3.5 text-signal" /> Assistant</div>
        <p className="mt-1 text-[13px] leading-snug">Got it — AC not cooling at 4412 Oak Hollow. Is today or tomorrow better for a visit?</p>
      </motion.div>
      <motion.div {...anim(1.6)} className="absolute bottom-[10%] right-[6%] glass-ink w-[220px] rounded-2xl p-3 shadow-lg animate-float [animation-delay:3s]">
        <div className="flex items-center gap-2 text-[12px] text-ink-fg-muted"><CalendarCheck className="h-3.5 w-3.5 text-cyan" /> Appointment requested</div>
        <p className="mt-1 text-[13.5px] font-medium">Tomorrow · 10:00–12:00</p>
        <p className="text-[12px] text-ink-fg-muted">Waiting for your confirmation</p>
      </motion.div>
      <motion.div {...anim(2.1)} className="absolute bottom-[14%] left-[4%] glass-ink w-[190px] rounded-2xl p-3 shadow-lg animate-float [animation-delay:2.2s]">
        <div className="flex items-center gap-2 text-[12px] text-ink-fg-muted"><DollarSign className="h-3.5 w-3.5 text-signal" /> Revenue recovered</div>
        <p className="mt-1 text-[22px] font-semibold tracking-[-0.02em] tnum text-signal">$18,420</p>
        <p className="text-[12px] text-ink-fg-muted">this month</p>
      </motion.div>
    </div>
  );
}

/* -------------------------------------------------------------------------- live conversation demo */
const SCRIPT: Array<{ from: "c" | "a"; text: string; tag?: string }> = [
  { from: "a", text: "Hi Maria, this is Hill Country Air. Sorry we missed your call! How can we help you today?", tag: "sent 3s after the missed call" },
  { from: "c", text: "My AC stopped blowing cold air this morning" },
  { from: "a", text: "That is no fun in this heat. What is the address for the job?" },
  { from: "c", text: "4412 Oak Hollow Dr, Austin 78731" },
  { from: "a", text: "Thanks. Is this urgent, or would sometime this week work?", tag: "lead qualified → team notified" },
  { from: "c", text: "Today if possible" },
  { from: "a", text: "Here are a few windows the team could come out: today 3–5 PM, tomorrow 8–10 AM or 10 AM–12 PM. Would any of those work? Once you pick one, the team will confirm it.", tag: "slots pulled from your calendar" },
  { from: "c", text: "Today 3-5 works" },
  { from: "a", text: "Perfect, I have requested 3–5 PM today with the team. They will confirm shortly by text.", tag: "appointment request → you confirm" },
];

export function ConversationDemo({ id }: { id?: string }) {
  const [n, setN] = React.useState(0);
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-100px" });
  const reduced = useReducedMotion();
  React.useEffect(() => {
    if (!inView) return;
    if (reduced) {
      setN(SCRIPT.length);
      return;
    }
    let i = 0;
    const tick = () => {
      i += 1;
      setN(i);
      if (i < SCRIPT.length) t = setTimeout(tick, SCRIPT[i - 1].from === "a" ? 1400 : 900);
    };
    let t = setTimeout(tick, 400);
    return () => clearTimeout(t);
  }, [inView, reduced]);
  return (
    <Section id={id}>
      <div className="grid items-center gap-12 lg:grid-cols-2">
        <div>
          <Eyebrow>Two-way, not auto-reply</Eyebrow>
          <Heading>A conversation that qualifies the job while you finish the one you are on.</Heading>
          <p className="mt-5 text-[16px] leading-relaxed text-ink-fg-muted">The assistant asks one question at a time, collects the address and urgency, proposes real windows from your calendar, and hands anything sensitive straight to a person. It never quotes a price you did not approve and never tells a customer they are booked until you confirm.</p>
          <ul className="mt-6 space-y-2.5">
            {["Every missed call texted back in seconds — after your phone rings", "Emergencies, complaints and pricing questions escalate to you", "Follow-ups on day 1 and 3 if they go quiet, stopping the moment they reply", "STOP honoured instantly; quiet hours respected"].map((t) => <li key={t} className="flex items-start gap-2.5 text-[15px]"><Check className="mt-1 h-4 w-4 shrink-0 text-signal" />{t}</li>)}
          </ul>
        </div>
        <div ref={ref} className="relative mx-auto w-full max-w-[380px]">
          <div className="rounded-[36px] border border-ink-border bg-ink-2 p-3 shadow-lg">
            <div className="rounded-[28px] bg-ink-3 p-4">
              <div className="mb-3 flex items-center justify-between text-[12px] text-ink-fg-muted"><span>Hill Country Air</span><span>(512) 555-0100</span></div>
              <div className="flex min-h-[460px] flex-col justify-end space-y-2">
                {SCRIPT.slice(0, n).map((m, i) => (
                  <motion.div key={i} initial={reduced ? false : { opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.35 }} className={cn("flex flex-col", m.from === "a" ? "items-start" : "items-end")}>
                    <div className={cn("max-w-[86%] rounded-2xl px-3.5 py-2 text-[13.5px] leading-snug", m.from === "a" ? "bg-white/[0.08] text-ink-fg" : "bg-signal text-white")}>{m.text}</div>
                    {m.tag ? <span className="mt-1 flex items-center gap-1 text-[10.5px] uppercase tracking-[0.08em] text-ink-fg-muted"><Sparkles className="h-3 w-3 text-signal" /> {m.tag}</span> : null}
                  </motion.div>
                ))}
                {n < SCRIPT.length && n > 0 ? <div className="flex items-start"><span className="rounded-2xl bg-white/[0.08] px-3 py-2 text-[12px] text-ink-fg-muted">···</span></div> : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------- how it works */
export function HowItWorks() {
  const steps = [
    { icon: PhoneMissed, title: "Your phone rings first", text: "Calls to your business number forward to your real phone. Nothing intercepts the ones you answer." },
    { icon: MessageSquareText, title: "Missed? Text-back in seconds", text: "No answer, busy, or voicemail — the caller gets a text from your number before they try the next company." },
    { icon: Bot, title: "The assistant qualifies", text: "It collects service, address and urgency, answers from your knowledge base, and escalates anything it should not answer." },
    { icon: CalendarCheck, title: "You confirm, revenue lands", text: "Appointment requests wait for your confirmation. Estimates get chased on day 2, 5, 10 and 21. Every dollar shows on your dashboard." },
  ];
  return (
    <Section>
      <div className="mx-auto max-w-2xl text-center"><Eyebrow>How it works</Eyebrow><Heading>From missed call to booked job, without a receptionist.</Heading></div>
      <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        {steps.map((s, i) => (
          <Reveal key={s.title} delay={i * 0.08}>
            <div className="group relative h-full rounded-2xl border border-ink-border bg-white/[0.03] p-6 transition-colors hover:bg-white/[0.05]">
              <span className="absolute right-5 top-5 text-[40px] font-semibold leading-none text-white/[0.06] tnum">0{i + 1}</span>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-signal/15 text-signal"><s.icon className="h-5 w-5" /></span>
              <h3 className="mt-5 text-[17px] font-semibold">{s.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-ink-fg-muted">{s.text}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------- features */
export const FEATURES = [
  { icon: PhoneMissed, title: "Missed-call text-back", text: "Fires on no-answer, busy and voicemail. Never before your phone had its chance." },
  { icon: Bot, title: "Guard-railed assistant", text: "Answers only from your knowledge base. Blocked from inventing prices, guarantees or bookings — enforced in code, not just prompts." },
  { icon: Hand, title: "One-tap takeover", text: "See exactly who is handling each thread. Take over, hand back, or pause the assistant per conversation." },
  { icon: Workflow, title: "Follow-up sequences", text: "Day 2 / 5 / 10 / 21 estimate chasing and quiet-lead nudges that stop the moment the customer replies." },
  { icon: CalendarCheck, title: "Appointments you confirm", text: "The assistant proposes windows from your hours. Customers are told it is booked only when you confirm." },
  { icon: DollarSign, title: "Revenue you can see", text: "Recovered and potential revenue, missed-call volume, response and conversion rates by day, source and hour." },
  { icon: Zap, title: "Automations with receipts", text: "Every rule runs once per event with a step-by-step log. No duplicate texts when a webhook retries." },
  { icon: ShieldCheck, title: "Built like infrastructure", text: "Tenant isolation, signed webhooks, opt-out enforcement, audit logs, MFA. See the security page for specifics." },
];

export function FeatureGrid({ compact }: { compact?: boolean }) {
  return (
    <Section>
      {!compact ? <div className="mx-auto max-w-2xl text-center"><Eyebrow>Everything you need to stop losing leads</Eyebrow><Heading>Serious revenue infrastructure for serious businesses.</Heading></div> : null}
      <div className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-4", !compact && "mt-14")}>
        {FEATURES.map((f, i) => (
          <Reveal key={f.title} delay={i * 0.05}>
            <div className="h-full rounded-2xl border border-ink-border bg-gradient-to-b from-white/[0.05] to-transparent p-5">
              <f.icon className="h-5 w-5 text-signal" />
              <h3 className="mt-4 text-[15.5px] font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-fg-muted">{f.text}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------- dashboard preview */
export function DashboardPreview() {
  const bars = [4, 7, 5, 9, 6, 11, 8, 13, 9, 12, 15, 14, 18, 16];
  return (
    <Section className="pt-0">
      <Reveal>
        <div className="relative overflow-hidden rounded-[28px] border border-ink-border bg-gradient-to-b from-ink-3 to-ink-2 p-2 shadow-lg">
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-signal/60 to-transparent" />
          <div className="rounded-[22px] bg-bg p-5 text-fg sm:p-7">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><p className="text-[12px] text-fg-subtle">Good morning, Dana.</p><p className="text-xl font-semibold tracking-[-0.02em]">Last 30 days: 37 missed calls caught, $18,420 recovered.</p></div>
              <div className="inline-flex rounded-xl bg-bg-subtle p-1 text-[12px]">{["Today", "7 days", "30 days"].map((t, i) => <span key={t} className={cn("rounded-lg px-3 py-1", i === 2 ? "bg-bg-elevated font-medium shadow-sm" : "text-fg-muted")}>{t}</span>)}</div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[["Revenue recovered", "$18,420", "+31%", true], ["Potential revenue", "$42,800", "+12%", false], ["Missed calls", "37", "−8%", false], ["Recovered leads", "24", "+19%", false]].map(([l, v, d, p]) => (
                <div key={l as string} className={cn("rounded-2xl border border-border bg-bg-elevated p-4", p && "bg-gradient-to-br from-bg-elevated to-signal-soft/50")}>
                  <p className="text-[12px] text-fg-muted">{l as string}</p>
                  <p className="mt-1 text-[24px] font-semibold tracking-[-0.02em] tnum">{v as string}</p>
                  <span className="mt-1 inline-block rounded-full bg-signal-soft px-1.5 text-[11px] font-medium text-signal-strong tnum">{d as string}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-3">
              <div className="rounded-2xl border border-border bg-bg-elevated p-4 lg:col-span-2">
                <p className="text-[13px] font-semibold">Recovery over time</p>
                <div className="mt-4 flex h-32 items-end gap-1.5">{bars.map((b, i) => <div key={i} className="flex-1 rounded-t-md bg-gradient-to-t from-signal/60 to-signal" style={{ height: `${(b / 18) * 100}%` }} />)}</div>
              </div>
              <div className="rounded-2xl border border-border bg-bg-elevated p-4">
                <p className="text-[13px] font-semibold">Needs a person</p>
                <div className="mt-3 rounded-xl border border-amber/30 bg-amber-soft/50 p-3"><p className="text-[13px] font-medium">Nora Bennett</p><p className="text-[12px] text-fg-muted">Customer mentioned a complaint about a previous visit</p></div>
                <div className="mt-2 rounded-xl border border-amber/30 bg-amber-soft/50 p-3"><p className="text-[13px] font-medium">James Whitfield</p><p className="text-[12px] text-fg-muted">Asked for a price on a full system — no range configured</p></div>
              </div>
            </div>
          </div>
        </div>
      </Reveal>
      <p className="mt-4 text-center text-[13px] text-ink-fg-muted">Illustrative dashboard. Your numbers come from your calls.</p>
    </Section>
  );
}

/* -------------------------------------------------------------------------- industries */
export const INDUSTRY_PAGES = [
  { slug: "hvac", name: "HVAC", blurb: "Summer no-cool calls and winter no-heat calls happen while every tech is on a roof. Catch them all." },
  { slug: "plumbing", name: "Plumbing", blurb: "Leaks do not wait. Text back in seconds and get the address before they call the next plumber." },
  { slug: "roofing", name: "Roofing", blurb: "Storm weeks bury your phone. Qualify every caller and chase every estimate automatically." },
  { slug: "electrical", name: "Electrical", blurb: "Panel upgrades and emergency calls both land on your voicemail. Neither should." },
  { slug: "landscaping", name: "Landscaping", blurb: "Spring rush, mower running, phone buzzing. Every missed call becomes a qualified lead." },
];

export function Industries() {
  return (
    <Section>
      <div className="mx-auto max-w-2xl text-center"><Eyebrow>Industries</Eyebrow><Heading>Built for the trades where a missed call is a lost job.</Heading></div>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {INDUSTRY_PAGES.map((i, idx) => (
          <Reveal key={i.slug} delay={idx * 0.05}>
            <Link href={`/${i.slug}`} className="group block h-full rounded-2xl border border-ink-border bg-white/[0.03] p-5 transition-colors hover:border-signal/40 hover:bg-white/[0.05]">
              <p className="text-[17px] font-semibold">{i.name}</p>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-fg-muted">{i.blurb}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-[13px] font-medium text-signal">Learn more <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" /></span>
            </Link>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------- pricing */
export interface PricingPlan { code: string; name: string; description: string; monthlyPriceCents: number; yearlyPriceCents: number; features: string[]; highlight?: boolean; limits: Record<string, number | boolean> }

export function PricingTable({ plans, standalone }: { plans: PricingPlan[]; standalone?: boolean }) {
  const [yearly, setYearly] = React.useState(false);
  const money = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
  return (
    <Section>
      <div className="mx-auto max-w-2xl text-center">
        <Eyebrow>Pricing</Eyebrow>
        <Heading>Published prices. No demo call required.</Heading>
        <p className="mt-4 text-[15px] text-ink-fg-muted">Every plan starts with a 14-day free trial of Business. Cancel any time from your billing page. SMS carrier fees are included in your message allowance.</p>
        <div className="mt-6 inline-flex items-center gap-1 rounded-xl border border-ink-border bg-white/[0.04] p-1 text-[13px]">
          <button onClick={() => setYearly(false)} className={cn("rounded-lg px-3 py-1.5 font-medium", !yearly ? "bg-white text-ink" : "text-ink-fg-muted")}>Monthly</button>
          <button onClick={() => setYearly(true)} className={cn("rounded-lg px-3 py-1.5 font-medium", yearly ? "bg-white text-ink" : "text-ink-fg-muted")}>Yearly <span className="ml-1 text-signal">2 months free</span></button>
        </div>
      </div>
      <div className="mt-12 grid gap-4 lg:grid-cols-3">
        {plans.map((p, i) => (
          <Reveal key={p.code} delay={i * 0.06}>
            <div className={cn("relative flex h-full flex-col rounded-3xl border p-7", p.highlight ? "border-signal/50 bg-gradient-to-b from-signal/10 to-transparent shadow-glow" : "border-ink-border bg-white/[0.03]")}>
              {p.highlight ? <span className="absolute -top-3 left-7 rounded-full bg-signal px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-white">Most popular</span> : null}
              <p className="text-[18px] font-semibold">{p.name}</p>
              <p className="mt-1 min-h-[40px] text-[13.5px] text-ink-fg-muted">{p.description}</p>
              <p className="mt-5 text-[40px] font-semibold leading-none tracking-[-0.03em] tnum">{money(yearly ? p.yearlyPriceCents / 12 : p.monthlyPriceCents)}<span className="text-[15px] font-normal text-ink-fg-muted">/mo</span></p>
              <p className="mt-1 text-[12.5px] text-ink-fg-muted">{yearly ? `${money(p.yearlyPriceCents)} billed yearly` : "billed monthly"}</p>
              <ul className="mt-6 flex-1 space-y-2.5 text-[14px]">{p.features.map((f) => <li key={f} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-signal" />{f}</li>)}</ul>
              <Button href="/signup" variant={p.highlight ? "signal" : "ink"} size="lg" className="mt-7">Start free trial</Button>
            </div>
          </Reveal>
        ))}
      </div>
      {standalone ? (
        <div className="mt-14 overflow-x-auto rounded-2xl border border-ink-border">
          <table className="w-full min-w-[640px] text-left text-[14px]">
            <thead className="bg-white/[0.04] text-[12px] uppercase tracking-[0.1em] text-ink-fg-muted"><tr><th className="px-5 py-3 font-medium">Compare</th>{plans.map((p) => <th key={p.code} className="px-5 py-3 font-medium">{p.name}</th>)}</tr></thead>
            <tbody className="divide-y divide-ink-border">
              {[["Business numbers", "phoneNumbers"], ["Team members", "teamMembers"], ["Messages / month", "smsPerMonth"], ["AI conversations / month", "aiConversationsPerMonth"], ["Automations", "automations"], ["Knowledge entries", "knowledgeEntries"], ["API & webhooks", "apiAccess"], ["Priority support", "prioritySupport"]].map(([label, key]) => (
                <tr key={key}><td className="px-5 py-3 text-ink-fg-muted">{label}</td>{plans.map((p) => { const v = p.limits[key]; return <td key={p.code} className="px-5 py-3 tnum">{typeof v === "boolean" ? (v ? <Check className="h-4 w-4 text-signal" /> : <span className="text-ink-fg-muted">—</span>) : v.toLocaleString("en-US")}</td>; })}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Section>
  );
}

/* -------------------------------------------------------------------------- faq */

export function FaqList({ items = FAQS, dark = true }: { items?: typeof FAQS; dark?: boolean }) {
  return (
    <div className={cn("divide-y", dark ? "divide-ink-border" : "divide-border")}>
      {items.map((f) => (
        <details key={f.q} className="group py-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-medium [&::-webkit-details-marker]:hidden">{f.q}<ChevronDown className="h-4 w-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180" /></summary>
          <p className={cn("mt-2 text-[14.5px] leading-relaxed", dark ? "text-ink-fg-muted" : "text-fg-muted")}>{f.a}</p>
        </details>
      ))}
    </div>
  );
}

export function FaqSection() {
  return (
    <Section>
      <div className="grid gap-10 lg:grid-cols-[1fr_1.6fr]">
        <div><Eyebrow>FAQ</Eyebrow><Heading>Straight answers.</Heading><p className="mt-4 text-[15px] text-ink-fg-muted">More on the <Link href="/faq" className="underline">full FAQ</Link> and <Link href="/security" className="underline">security page</Link>.</p></div>
        <FaqList items={FAQS.slice(0, 5)} />
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------- cta */
export function FinalCta() {
  return (
    <Section className="pb-24">
      <div className="relative overflow-hidden rounded-[32px] border border-ink-border bg-gradient-to-br from-ink-3 via-ink-2 to-ink p-10 text-center sm:p-16">
        <div className="absolute -top-24 left-1/2 h-64 w-[600px] -translate-x-1/2 rounded-full bg-signal/20 blur-[100px]" aria-hidden />
        <div className="relative">
          <Heading size="xl">Stop losing the leads you already paid for.</Heading>
          <p className="mx-auto mt-5 max-w-xl text-[16px] text-ink-fg-muted">Set up takes about ten minutes. Nothing goes live until you say so, and your phone keeps ringing exactly as it does today.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><Button href="/signup" variant="ink" size="lg">Start Recovering Revenue <ArrowRight className="h-4 w-4" /></Button><Button href="/how-it-works#demo" size="lg" className="border border-ink-border bg-white/[0.04] text-ink-fg hover:bg-white/[0.08]">Watch Demo</Button></div>
        </div>
      </div>
    </Section>
  );
}
