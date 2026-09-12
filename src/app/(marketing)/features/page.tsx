import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/pages";
import { ConversationDemo, DashboardPreview, FeatureGrid, FinalCta } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Features", description: "Missed-call text-back, a guard-railed assistant, one-tap takeover, follow-up sequences, appointment requests and revenue analytics.", alternates: { canonical: "/features" } };

export default function FeaturesPage() {
  return (
    <>
      <PageHero eyebrow="Features" title="Everything between the missed call and the booked job." text="Each piece exists because a home-service owner asked for it: ring first, text back fast, never over-promise, chase quietly, show the money." />
      <FeatureGrid compact />
      <ConversationDemo />
      <DashboardPreview />
      <FinalCta />
    </>
  );
}
