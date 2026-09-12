import type { Metadata } from "next";
import { LegalDoc, TERMS } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Terms of service", alternates: { canonical: "/terms" } };

export default function TermsPage() {
  return <LegalDoc title="Terms of Service" updated="September 12, 2026" sections={TERMS} />;
}
