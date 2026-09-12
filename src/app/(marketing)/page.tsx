import type { Metadata } from "next";
import { ConversationDemo, DashboardPreview, FaqSection, FeatureGrid, FinalCta, Hero, HowItWorks, Industries, PricingTable } from "@/components/marketing/sections";
import { PLAN_CATALOG } from "@/lib/billing/plans";
import { JsonLd, organizationLd, softwareLd, faqLd } from "@/components/marketing/seo";
import { FAQS } from "@/lib/marketing/content";

export const metadata: Metadata = {
  title: "RevenueRecover AI — Turn missed calls into booked customers",
  description: "Missed-call text-back in seconds, a guard-railed assistant that qualifies leads, and automatic estimate follow-up for HVAC, plumbing, roofing and electrical companies.",
  alternates: { canonical: "/" },
};

export default function HomePage() {
  return (
    <>
      <JsonLd data={[organizationLd(), softwareLd(), faqLd(FAQS.slice(0, 5))]} />
      <Hero />
      <HowItWorks />
      <ConversationDemo id="demo" />
      <DashboardPreview />
      <FeatureGrid />
      <Industries />
      <PricingTable plans={PLAN_CATALOG} />
      <FaqSection />
      <FinalCta />
    </>
  );
}
