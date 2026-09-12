import type { Metadata } from "next";
import { PageHero, SecurityBody } from "@/components/marketing/pages";
import { FinalCta } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Security", description: "How RevenueRecover AI protects your business data: tenant isolation, signed webhooks, opt-out enforcement, guard-railed AI, audit logs and MFA, described accurately.", alternates: { canonical: "/security" } };

export default function SecurityPage() {
  return (
    <>
      <PageHero eyebrow="Security" title="What we actually do to protect your data." text="No marketing adjectives. This page lists the controls that exist in the product today and what they do, and what we do not claim." cta={false} />
      <SecurityBody />
      <FinalCta />
    </>
  );
}
