import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/pages";
import { FaqList, FinalCta, PricingTable, Section } from "@/components/marketing/sections";
import { FAQS } from "@/lib/marketing/content";
import { PLAN_CATALOG } from "@/lib/billing/plans";

export const metadata: Metadata = { title: "Pricing", description: "Starter $49/mo, Business $99/mo, Pro $249/mo. Published pricing, 14-day free trial, cancel any time.", alternates: { canonical: "/pricing" } };

const PRICING_FAQ = [
  { q: "What counts as a message?", a: "Each SMS segment sent from your number: text-backs, assistant replies, follow-ups and messages your team sends. Inbound messages are free. Long texts use more than one segment." },
  { q: "What happens if I hit a limit?", a: "The assistant pauses gracefully and routes conversations to your team, you get notified, and you can upgrade on the spot. We never silently drop customer messages." },
  { q: "Is there a contract?", a: "No. Monthly plans cancel from the billing page and stay active until the period ends. Yearly plans are billed up front with two months free." },
  { q: "Do I need Twilio?", a: "Yes. Your business number lives in your own Twilio account so you always own it. The per-number cost (typically around a dollar a month) is billed by Twilio; the message allowances above are what we include." },
  ...FAQS.slice(0, 2),
];

export default function PricingPage() {
  return (
    <>
      <PageHero eyebrow="Pricing" title="Simple plans. Real numbers." text="One missed job usually covers a month. Every plan includes text-back, the assistant, follow-up sequences, appointments and analytics." cta={false} />
      <PricingTable plans={PLAN_CATALOG} standalone />
      <Section className="pt-0">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-2xl font-semibold tracking-[-0.02em]">Pricing questions</h2>
          <FaqList items={PRICING_FAQ} />
        </div>
      </Section>
      <FinalCta />
    </>
  );
}
