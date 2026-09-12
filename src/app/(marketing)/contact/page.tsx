import type { Metadata } from "next";
import { ContactForm, PageHero } from "@/components/marketing/pages";
import { Section } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Contact", description: "Talk to the RevenueRecover AI team about setup, security, or partnerships.", alternates: { canonical: "/contact" } };

export default function ContactPage() {
  return (
    <>
      <PageHero eyebrow="Contact" title="Talk to a person." text="Setup help, security questions, partnership or press: send a note and a human replies." cta={false} />
      <Section className="pt-0">
        <div className="mx-auto max-w-2xl">
          <ContactForm />
        </div>
      </Section>
    </>
  );
}
