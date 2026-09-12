import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/pages";
import { ConversationDemo, FinalCta, HowItWorks } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "How it works", description: "Your phone rings first. Missed calls get a text in seconds. The assistant qualifies the lead and you confirm the appointment.", alternates: { canonical: "/how-it-works" } };

export default function HowItWorksPage() {
  return (
    <>
      <PageHero eyebrow="How it works" title="Four steps. None of them change how your phone rings." text="Connect a business number, forward it to your phone, teach the assistant your services, and go live. Here is exactly what happens on a missed call." />
      <HowItWorks />
      <ConversationDemo id="demo" />
      <FinalCta />
    </>
  );
}
