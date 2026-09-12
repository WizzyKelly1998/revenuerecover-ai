import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/pages";
import { FaqList, FinalCta, Section } from "@/components/marketing/sections";
import { FAQS } from "@/lib/marketing/content";
import { JsonLd, faqLd } from "@/components/marketing/seo";

export const metadata: Metadata = { title: "FAQ", description: "Answers about how the assistant works, texting rules, integrations, pricing and data isolation.", alternates: { canonical: "/faq" } };

export default function FaqPage() {
  return (
    <>
      <JsonLd data={faqLd(FAQS)} />
      <PageHero eyebrow="FAQ" title="Straight answers." text="If it is not here, ask us on the contact page." cta={false} />
      <Section className="pt-0">
        <div className="mx-auto max-w-3xl">
          <FaqList />
        </div>
      </Section>
      <FinalCta />
    </>
  );
}
