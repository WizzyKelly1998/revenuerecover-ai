import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/pages";
import { FinalCta, Industries } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Industries — HVAC, plumbing, roofing, electrical, landscaping", description: "RevenueRecover AI is built for U.S. home-service businesses where a missed call is a lost job.", alternates: { canonical: "/industries" } };

export default function IndustriesPage() {
  return (
    <>
      <PageHero eyebrow="Industries" title="Built for the trades." text="Different trades, same problem: the phone rings when nobody can answer. Pick your industry to see how the assistant handles your calls." cta={false} />
      <Industries />
      <FinalCta />
    </>
  );
}
