import type { AuditCatalog } from './catalog';

export const DEMO_PRESET_SLUGS = [
  'court-ai-rules',
  'privacy-adm-app-1-7',
  'financial-services-ai',
  'government-ai-frameworks',
  'health-and-cyber-ai',
] as const;

export type DemoPresetSlug = (typeof DEMO_PRESET_SLUGS)[number];

export interface DemoPresetDefinition {
  slug: DemoPresetSlug;
  label: string;
  description: string;
  theme: string;
  packHref: string;
}

export const DEMO_PRESETS: Readonly<Record<DemoPresetSlug, DemoPresetDefinition>> = {
  'court-ai-rules': {
    slug: 'court-ai-rules',
    label: 'Court AI rules',
    description: 'Pre-filtered to Australian court and tribunal generative AI practice notes.',
    theme: 'courts-tribunals',
    packHref: '/pack?pack=court',
  },
  'privacy-adm-app-1-7': {
    slug: 'privacy-adm-app-1-7',
    label: 'Privacy Act & APP 1.7 ADM',
    description:
      'Pre-filtered to Privacy Act, OAIC guidance, and automated decision-making obligations.',
    theme: 'privacy-data',
    packHref: '/pack?who=privacy_act_entity',
  },
  'financial-services-ai': {
    slug: 'financial-services-ai',
    label: 'Financial services AI',
    description:
      'Pre-filtered to APRA, ASIC, and financial sector AI governance expectations.',
    theme: 'financial-sector',
    packHref: '/pack?who=financial_services',
  },
  'government-ai-frameworks': {
    slug: 'government-ai-frameworks',
    label: 'Government AI frameworks',
    description:
      'Pre-filtered to Commonwealth, state, and territory public-sector AI frameworks.',
    theme: 'public-sector',
    packHref: '/pack?who=commonwealth_entity,state_entity',
  },
  'health-and-cyber-ai': {
    slug: 'health-and-cyber-ai',
    label: 'Health & cyber security AI',
    description:
      'Pre-filtered to cyber security, operational resilience, and high-assurance AI controls.',
    theme: 'cyber-security',
    packHref: '/pack?sector=health-cyber',
  },
};

const PRESET_ALIASES: Readonly<Record<string, DemoPresetSlug>> = {
  'court-ai-rules': 'court-ai-rules',
  court: 'court-ai-rules',
  courts: 'court-ai-rules',
  'privacy-adm-app-1-7': 'privacy-adm-app-1-7',
  privacy: 'privacy-adm-app-1-7',
  adm: 'privacy-adm-app-1-7',
  'app-1-7': 'privacy-adm-app-1-7',
  'financial-services-ai': 'financial-services-ai',
  financial: 'financial-services-ai',
  finance: 'financial-services-ai',
  'government-ai-frameworks': 'government-ai-frameworks',
  government: 'government-ai-frameworks',
  gov: 'government-ai-frameworks',
  'health-and-cyber-ai': 'health-and-cyber-ai',
  health: 'health-and-cyber-ai',
  cyber: 'health-and-cyber-ai',
  'health-cyber': 'health-and-cyber-ai',
};

export interface DemoScopeResolution {
  preset: DemoPresetDefinition | null;
  requestedPolicyId: string | null;
  matchedPolicyTitle: string | null;
  initialTheme: string | null;
  initialSearch: string | null;
  autoSwitchToTracker: boolean;
}

export function resolveDemoPreset(
  rawPreset: string | string[] | undefined,
): DemoPresetDefinition | null {
  const value = Array.isArray(rawPreset) ? rawPreset[0] : rawPreset;
  if (!value) return null;
  const slug = PRESET_ALIASES[value.trim().toLowerCase()];
  return slug ? DEMO_PRESETS[slug] : null;
}

export function resolveDemoScope(
  params: Record<string, string | string[] | undefined>,
  catalog: AuditCatalog,
): DemoScopeResolution {
  const preset = resolveDemoPreset(params.preset);
  const rawPolicy = Array.isArray(params.policy) ? params.policy[0] : params.policy;
  const requestedPolicyId = rawPolicy?.trim() ? rawPolicy.trim() : null;
  const matchedPolicy = requestedPolicyId
    ? catalog.policies.find((policy) => policy.id === requestedPolicyId) ?? null
    : null;

  return {
    preset,
    requestedPolicyId,
    matchedPolicyTitle: matchedPolicy?.title ?? null,
    initialTheme: preset ? preset.theme : null,
    initialSearch: matchedPolicy ? matchedPolicy.title : null,
    autoSwitchToTracker: Boolean(preset || matchedPolicy),
  };
}
