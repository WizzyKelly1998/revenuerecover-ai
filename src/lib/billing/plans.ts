import type { PlanLimits } from "@/db/schema/billing";

export type PlanCode = "STARTER" | "BUSINESS" | "PRO";

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  description: string;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  limits: PlanLimits;
  features: string[];
  sortOrder: number;
  highlight?: boolean;
}

/**
 * Plan catalog. Published pricing (a deliberate contrast to sales-led competitors). Stripe Price IDs
 * are mapped from env at runtime so the same catalog works with test and live keys.
 */
export const PLAN_CATALOG: PlanDefinition[] = [
  {
    code: "STARTER",
    name: "Starter",
    description: "For owner-operators who cannot answer every call from the job site.",
    monthlyPriceCents: 4900,
    yearlyPriceCents: 49000,
    limits: {
      phoneNumbers: 1,
      teamMembers: 3,
      smsPerMonth: 750,
      aiConversationsPerMonth: 150,
      aiTokensPerMonth: 1_500_000,
      automations: 5,
      knowledgeEntries: 50,
      apiAccess: false,
      prioritySupport: false,
    },
    features: [
      "1 business number with call forwarding",
      "Missed-call text-back in seconds",
      "Two-way AI conversations",
      "Lead CRM and timeline",
      "Appointment requests",
      "Estimate follow-up sequences",
      "Owner alerts by SMS and email",
      "750 messages / month",
    ],
    sortOrder: 1,
  },
  {
    code: "BUSINESS",
    name: "Business",
    description: "For growing crews with an office and more than one truck on the road.",
    monthlyPriceCents: 9900,
    yearlyPriceCents: 99000,
    limits: {
      phoneNumbers: 3,
      teamMembers: 10,
      smsPerMonth: 3000,
      aiConversationsPerMonth: 600,
      aiTokensPerMonth: 6_000_000,
      automations: 25,
      knowledgeEntries: 250,
      apiAccess: true,
      prioritySupport: false,
    },
    features: [
      "Everything in Starter",
      "3 business numbers",
      "Up to 10 team members with roles",
      "Custom automation rules",
      "Analytics and exports",
      "Outbound webhooks and API access",
      "Knowledge documents",
      "3,000 messages / month",
    ],
    sortOrder: 2,
    highlight: true,
  },
  {
    code: "PRO",
    name: "Pro",
    description: "For multi-location operators who need volume, control and priority support.",
    monthlyPriceCents: 24900,
    yearlyPriceCents: 249000,
    limits: {
      phoneNumbers: 10,
      teamMembers: 50,
      smsPerMonth: 10000,
      aiConversationsPerMonth: 2500,
      aiTokensPerMonth: 25_000_000,
      automations: 100,
      knowledgeEntries: 1000,
      apiAccess: true,
      prioritySupport: true,
    },
    features: [
      "Everything in Business",
      "10 business numbers",
      "Up to 50 team members",
      "Priority support",
      "Higher AI and messaging limits",
      "Audit log access",
      "10,000 messages / month",
    ],
    sortOrder: 3,
  },
];

export const TRIAL_DAYS = 14;

export function getPlan(code: PlanCode): PlanDefinition {
  const p = PLAN_CATALOG.find((x) => x.code === code);
  if (!p) throw new Error(`Unknown plan ${code}`);
  return p;
}

export function formatPrice(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
