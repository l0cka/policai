export type PackKind = 'court_pack' | 'organisation_pack';
export type SubscriptionPlan = 'free' | 'practitioner' | 'team' | 'enterprise';

export interface PackProduct {
  kind: PackKind;
  name: string;
  amountCentsAud: number;
  displayPrice: string;
  description: string;
}

export interface PlanDefinition {
  plan: SubscriptionPlan;
  name: string;
  monthlyCentsAud: number | null;
  annualCentsAud: number | null;
  seatLimit: number;
}

export const PACK_PRODUCTS: Readonly<Record<PackKind, PackProduct>> = {
  court_pack: {
    kind: 'court_pack',
    name: 'Policai Court AI Readiness Pack',
    amountCentsAud: 24900,
    displayPrice: 'AUD $249 (no GST charged)',
    description:
      'All verified Australian court and tribunal AI practice notes, structured requirements, verbatim pinpoints, and SHA-256 provenance (PDF, CSV, JSON, Markdown). 100% creditable toward a subscription within 30 days.',
  },
  organisation_pack: {
    kind: 'organisation_pack',
    name: 'Policai Organisation AI Obligation Pack',
    amountCentsAud: 49500,
    displayPrice: 'AUD $495 (no GST charged)',
    description:
      'Tailored Federal and state AI obligation scope with legal force, verbatim scope quotes, verified obligations, and SHA-256 provenance. 100% creditable toward a subscription within 30 days.',
  },
};

export const SUBSCRIPTION_PLANS: Readonly<Record<SubscriptionPlan, PlanDefinition>> = {
  free: {
    plan: 'free',
    name: 'Free',
    monthlyCentsAud: 0,
    annualCentsAud: 0,
    seatLimit: 1,
  },
  practitioner: {
    plan: 'practitioner',
    name: 'Practitioner',
    monthlyCentsAud: 14900,
    annualCentsAud: 149000,
    seatLimit: 1,
  },
  team: {
    plan: 'team',
    name: 'Team / Law Firm',
    monthlyCentsAud: 44900,
    annualCentsAud: 449000,
    seatLimit: 10,
  },
  enterprise: {
    plan: 'enterprise',
    name: 'Enterprise / Government',
    monthlyCentsAud: 125000,
    annualCentsAud: 1500000,
    seatLimit: 100,
  },
};

export function isPackKind(value: unknown): value is PackKind {
  return value === 'court_pack' || value === 'organisation_pack';
}
