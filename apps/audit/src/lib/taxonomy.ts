export const JURISDICTIONS = [
  { key: 'federal', label: 'Federal', shortLabel: 'FED', colorVar: 'var(--jd-federal)', order: 0 },
  { key: 'nsw', label: 'New South Wales', shortLabel: 'NSW', colorVar: 'var(--jd-nsw)', order: 1 },
  { key: 'vic', label: 'Victoria', shortLabel: 'VIC', colorVar: 'var(--jd-vic)', order: 2 },
  { key: 'qld', label: 'Queensland', shortLabel: 'QLD', colorVar: 'var(--jd-qld)', order: 3 },
  { key: 'wa', label: 'Western Australia', shortLabel: 'WA', colorVar: 'var(--jd-wa)', order: 4 },
  { key: 'sa', label: 'South Australia', shortLabel: 'SA', colorVar: 'var(--jd-sa)', order: 5 },
  { key: 'tas', label: 'Tasmania', shortLabel: 'TAS', colorVar: 'var(--jd-tas)', order: 6 },
  {
    key: 'act',
    label: 'Australian Capital Territory',
    shortLabel: 'ACT',
    colorVar: 'var(--jd-act)',
    order: 7,
  },
  {
    key: 'nt',
    label: 'Northern Territory',
    shortLabel: 'NT',
    colorVar: 'var(--jd-nt)',
    order: 8,
  },
] as const;

export type JurisdictionKey = (typeof JURISDICTIONS)[number]['key'];

export const LEGAL_FORCES = [
  {
    key: 'binding',
    label: 'Binding',
    description: 'Law, a legislative instrument, an enforceable code or a court direction.',
    order: 0,
  },
  {
    key: 'government_mandatory',
    label: 'Mandatory for government',
    description: 'Policy that the named government bodies must follow.',
    order: 1,
  },
  {
    key: 'expectation',
    label: 'Expectation',
    description: 'Guidance from a regulator or court on how existing duties apply.',
    order: 2,
  },
  {
    key: 'voluntary',
    label: 'Voluntary',
    description: 'Guidance, frameworks and standards that nobody is required to follow.',
    order: 3,
  },
  {
    key: 'proposed',
    label: 'Proposed',
    description: 'A bill, draft or consultation that binds nobody yet.',
    order: 4,
  },
] as const;

export type LegalForceKey = (typeof LEGAL_FORCES)[number]['key'];

export const THEMES = [
  { key: 'generative-ai', label: 'Generative AI' },
  { key: 'courts-tribunals', label: 'Courts and tribunals' },
  { key: 'ai-governance', label: 'AI governance' },
  { key: 'transparency-disclosure', label: 'Transparency and disclosure' },
  { key: 'public-sector', label: 'Public sector use' },
  { key: 'risk-assurance', label: 'Risk and assurance' },
  { key: 'responsible-ai', label: 'Responsible AI and ethics' },
  { key: 'cyber-security', label: 'Cyber security' },
  { key: 'privacy-data', label: 'Privacy and data' },
  { key: 'legal-practice', label: 'Evidence and legal practice' },
  { key: 'human-oversight', label: 'Human oversight and verification' },
  { key: 'self-represented-litigants', label: 'Self-represented litigants' },
  { key: 'strategy-adoption', label: 'Strategy and adoption' },
  { key: 'automated-decisions', label: 'Automated decision-making' },
  { key: 'procurement-supply', label: 'Procurement and supply chain' },
  { key: 'employment', label: 'Employment and workplace' },
  { key: 'standards', label: 'Standards and lifecycle' },
  { key: 'agentic-ai', label: 'Agentic AI' },
  { key: 'frontier-ai', label: 'Frontier AI' },
  { key: 'financial-sector', label: 'Financial sector' },
  { key: 'infrastructure', label: 'Infrastructure and energy' },
  { key: 'online-safety', label: 'Online safety and deepfakes' },
] as const;

export type ThemeKey = (typeof THEMES)[number]['key'];

export const AUDIENCES = [
  { key: 'commonwealth_entity', label: 'Australian Government entities', universal: false },
  { key: 'state_entity', label: 'State and territory government bodies', universal: false },
  { key: 'privacy_act_entity', label: 'Organisations covered by the Privacy Act', universal: false },
  {
    key: 'financial_services',
    label: 'Financial services, banking, insurance and markets',
    universal: false,
  },
  { key: 'online_service', label: 'Online services, apps and AI products', universal: false },
  { key: 'court_user', label: 'Lawyers and parties in courts and tribunals', universal: false },
  { key: 'judicial_officer', label: 'Judges and tribunal members', universal: false },
  { key: 'education', label: 'Schools, teachers and students', universal: false },
  { key: 'election_participant', label: 'People who publish electoral material', universal: false },
  { key: 'data_centre', label: 'Data centre and AI infrastructure developers', universal: false },
  { key: 'any_organisation', label: 'Any organisation using AI', universal: true },
  { key: 'anyone', label: 'Everyone', universal: true },
] as const;

export type AudienceKey = (typeof AUDIENCES)[number]['key'];

export const NON_UNIVERSAL_AUDIENCES = AUDIENCES.filter((item) => !item.universal);

export const UNIVERSAL_AUDIENCE_KEYS: ReadonlySet<string> = new Set(
  AUDIENCES.filter((item) => item.universal).map((item) => item.key),
);

export const MODALITIES = [
  { key: 'prohibited', label: 'Prohibited', order: 0 },
  { key: 'must_not', label: 'Must not', order: 1 },
  { key: 'must', label: 'Must', order: 2 },
  { key: 'should_not', label: 'Should not', order: 3 },
  { key: 'should', label: 'Should', order: 4 },
  { key: 'will', label: 'Will', order: 5 },
  { key: 'may', label: 'May', order: 6 },
] as const;

export type ModalityKey = (typeof MODALITIES)[number]['key'];

export const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;

export type RemediationPriority = (typeof PRIORITIES)[number];

export interface PriorityMeta {
  key: RemediationPriority;
  label: string;
  order: number;
}

export const PRIORITY_META: Readonly<Record<RemediationPriority, PriorityMeta>> = {
  critical: { key: 'critical', label: 'Critical', order: 0 },
  high: { key: 'high', label: 'High', order: 1 },
  medium: { key: 'medium', label: 'Medium', order: 2 },
  low: { key: 'low', label: 'Low', order: 3 },
};

export type TaxonomyReadinessStatus =
  | 'not_assessed'
  | 'evidence_recorded'
  | 'gap_identified'
  | 'not_applicable_documented'
  | 'drift_review_required';

export interface ReadinessStatusMeta {
  key: TaxonomyReadinessStatus;
  label: string;
  shortLabel: string;
  description: string;
  auditorOnly: boolean;
  order: number;
}

export const READINESS_STATUS_META: Readonly<Record<TaxonomyReadinessStatus, ReadinessStatusMeta>> =
  {
    evidence_recorded: {
      key: 'evidence_recorded',
      label: 'Evidence recorded',
      shortLabel: 'Evidence',
      description: 'Internal control evidence reviewed and attested by an auditor.',
      auditorOnly: true,
      order: 0,
    },
    gap_identified: {
      key: 'gap_identified',
      label: 'Gap identified',
      shortLabel: 'Gap',
      description: 'Internal remediation gap recorded for follow-up.',
      auditorOnly: false,
      order: 1,
    },
    drift_review_required: {
      key: 'drift_review_required',
      label: 'Drift review required',
      shortLabel: 'Drift review',
      description: 'Primary source SHA-256 changed; auditor re-review required.',
      auditorOnly: true,
      order: 2,
    },
    not_applicable_documented: {
      key: 'not_applicable_documented',
      label: 'Not applicable (documented)',
      shortLabel: 'N/A',
      description: 'Documented rationale recorded and attested by an auditor.',
      auditorOnly: true,
      order: 3,
    },
    not_assessed: {
      key: 'not_assessed',
      label: 'Not assessed',
      shortLabel: 'Unassessed',
      description: 'Awaiting initial human review.',
      auditorOnly: false,
      order: 4,
    },
  };

const JURISDICTION_BY_KEY = new Map<string, (typeof JURISDICTIONS)[number]>(
  JURISDICTIONS.map((item) => [item.key, item]),
);
const LEGAL_FORCE_BY_KEY = new Map<string, (typeof LEGAL_FORCES)[number]>(
  LEGAL_FORCES.map((item) => [item.key, item]),
);
const THEME_BY_KEY = new Map<string, (typeof THEMES)[number]>(
  THEMES.map((item) => [item.key, item]),
);
const AUDIENCE_BY_KEY = new Map<string, (typeof AUDIENCES)[number]>(
  AUDIENCES.map((item) => [item.key, item]),
);
const MODALITY_BY_KEY = new Map<string, (typeof MODALITIES)[number]>(
  MODALITIES.map((item) => [item.key, item]),
);

function fallbackLabel(key: string): string {
  if (!key) return '';
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function getJurisdictionLabel(key: string): string {
  return JURISDICTION_BY_KEY.get(key)?.label ?? fallbackLabel(key);
}

export function getJurisdictionShortLabel(key: string): string {
  return JURISDICTION_BY_KEY.get(key)?.shortLabel ?? key.toUpperCase();
}

export function getJurisdictionOrder(key: string): number {
  return JURISDICTION_BY_KEY.get(key)?.order ?? 99;
}

export function getJurisdictionColorVar(jurisdiction: string): string {
  return JURISDICTION_BY_KEY.get(jurisdiction.toLowerCase())?.colorVar ?? 'var(--primary)';
}

export function getLegalForceLabel(key: string): string {
  if (!key || key === 'unscoped') return 'Scope pending review';
  return LEGAL_FORCE_BY_KEY.get(key)?.label ?? fallbackLabel(key);
}

export function getLegalForceOrder(key: string): number {
  return LEGAL_FORCE_BY_KEY.get(key)?.order ?? 99;
}

export function getThemeLabel(key: string): string {
  return THEME_BY_KEY.get(key)?.label ?? fallbackLabel(key);
}

export function getAudienceLabel(key: string): string {
  return AUDIENCE_BY_KEY.get(key)?.label ?? fallbackLabel(key);
}

export function getModalityLabel(key: string): string {
  if (!key) return 'Instrument-level';
  return MODALITY_BY_KEY.get(key)?.label ?? fallbackLabel(key);
}

export function getModalityOrder(key: string): number {
  return MODALITY_BY_KEY.get(key)?.order ?? 99;
}

export function isRemediationPriority(value: unknown): value is RemediationPriority {
  return typeof value === 'string' && (PRIORITIES as readonly string[]).includes(value);
}

export function getPriorityLabel(key: string): string {
  return isRemediationPriority(key) ? PRIORITY_META[key].label : fallbackLabel(key);
}

export function getPriorityOrder(key: string): number {
  return isRemediationPriority(key) ? PRIORITY_META[key].order : 99;
}

export function getReadinessStatusMeta(status: TaxonomyReadinessStatus): ReadinessStatusMeta {
  return READINESS_STATUS_META[status];
}

export function getReadinessStatusLabel(status: string): string {
  if (Object.hasOwn(READINESS_STATUS_META, status)) {
    return READINESS_STATUS_META[status as TaxonomyReadinessStatus].label;
  }
  return fallbackLabel(status);
}
