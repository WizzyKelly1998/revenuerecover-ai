const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

export function JsonLd({ data }: { data: object | object[] }) {
  const list = Array.isArray(data) ? data : [data];
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(list.length === 1 ? list[0] : list).replace(/</g, "\\u003c") }} />;
}

export function organizationLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "RevenueRecover AI",
    url: APP_URL,
    logo: `${APP_URL}/icon.svg`,
    description: "Missed-call recovery, two-way follow-up and estimate chasing for home-service businesses.",
  };
}

export function softwareLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "RevenueRecover AI",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: APP_URL,
    offers: [
      { "@type": "Offer", name: "Starter", price: "99", priceCurrency: "USD", billingIncrement: "P1M" },
      { "@type": "Offer", name: "Business", price: "249", priceCurrency: "USD", billingIncrement: "P1M" },
      { "@type": "Offer", name: "Pro", price: "499", priceCurrency: "USD", billingIncrement: "P1M" },
    ],
  };
}

export function faqLd(items: Array<{ q: string; a: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
  };
}

export function breadcrumbLd(items: Array<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: `${APP_URL}${it.path}` })),
  };
}
