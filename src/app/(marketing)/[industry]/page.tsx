import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { INDUSTRY_CONTENT } from "@/lib/marketing/industries";
import { IndustryBody, PageHero } from "@/components/marketing/pages";
import { FeatureGrid, FinalCta } from "@/components/marketing/sections";
import { JsonLd, breadcrumbLd } from "@/components/marketing/seo";

export function generateStaticParams() {
  return Object.keys(INDUSTRY_CONTENT).map((industry) => ({ industry }));
}

export async function generateMetadata({ params }: { params: Promise<{ industry: string }> }): Promise<Metadata> {
  const { industry } = await params;
  const c = INDUSTRY_CONTENT[industry];
  if (!c) return {};
  return { title: c.title, description: c.description, alternates: { canonical: `/${industry}` }, openGraph: { title: c.title, description: c.description } };
}

export default async function IndustryPage({ params }: { params: Promise<{ industry: string }> }) {
  const { industry } = await params;
  const c = INDUSTRY_CONTENT[industry];
  if (!c) notFound();
  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Industries", path: "/industries" }, { name: c.name, path: `/${industry}` }])} />
      <PageHero eyebrow={`For ${c.name} companies`} title={c.headline} text={c.intro} />
      <IndustryBody c={c} />
      <FeatureGrid />
      <FinalCta />
    </>
  );
}
