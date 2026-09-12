import type { Metadata } from "next";
import { LegalDoc, PRIVACY } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Privacy policy", alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return <LegalDoc title="Privacy Policy" updated="September 12, 2026" sections={PRIVACY} />;
}
