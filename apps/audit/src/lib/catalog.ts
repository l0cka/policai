import { UNIVERSAL_AUDIENCE_KEYS } from './taxonomy';

export interface AuditCatalogPolicy {
  id: string;
  title: string;
  jurisdiction: string;
  type: string;
  status: string;
  themes: string[];
  sourceUrl: string;
  checkedAt?: string;
  revisionHash: string;
  sourceContentHash: string;
}

export interface AuditRuleScope {
  policyId: string;
  kind: 'rule' | 'not_a_rule';
  legalForce?: string;
  appliesTo?: string[];
  scope?: {
    quote: string;
    pinpoint: string;
    url: string;
  };
  note?: string;
}

export interface AuditObligation {
  id: string;
  policyId: string;
  domain: string;
  actor: string;
  modality: string;
  action: string;
  conditions: string[];
  exceptions: string[];
  topics: string[];
  source: {
    url: string;
    contentHash: string;
    locator: string;
    quote: string;
  };
  reviewedAt?: string;
}

export interface AuditChunkDiffChange {
  locator: string;
  headingPath: string[];
  previousChunkHash?: string;
  newChunkHash?: string;
  previousExcerpt?: string;
  newExcerpt?: string;
}

export interface AuditPolicyChunkDiff {
  policyId: string;
  previousSourceHash: string;
  newSourceHash: string;
  generatedAt: string;
  added: AuditChunkDiffChange[];
  removed: AuditChunkDiffChange[];
  modified: AuditChunkDiffChange[];
}

export interface AuditCatalog {
  catalogVersion: string;
  generatedAt: string;
  policies: AuditCatalogPolicy[];
  ruleScopes: AuditRuleScope[];
  obligations: AuditObligation[];
  chunkDiffs?: Record<string, AuditPolicyChunkDiff>;
}

export interface PackScopeParams {
  packKind: 'court_pack' | 'organisation_pack';
  audiences: string[];
  jurisdictions: string[];
  policyIds: string[];
  themes?: string[];
}

export interface SelectedPackScope {
  policies: AuditCatalogPolicy[];
  scopesByPolicyId: Record<string, AuditRuleScope>;
  obligations: AuditObligation[];
}

const AUDIENCE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  private: ['privacy_act_entity'],
  privacy: ['privacy_act_entity'],
  financial: ['financial_services'],
  'financial-services': ['financial_services'],
  government: ['commonwealth_entity', 'state_entity'],
  gov: ['commonwealth_entity', 'state_entity'],
  courts: ['court_user', 'judicial_officer'],
  courts_legal: ['court_user', 'judicial_officer'],
  legal: ['court_user', 'judicial_officer'],
};

const SECTOR_THEME_ALIASES: Readonly<Record<string, readonly string[]>> = {
  health: ['cyber-security', 'privacy-data'],
  'health-cyber': ['cyber-security', 'privacy-data'],
  health_cyber: ['cyber-security', 'privacy-data'],
  'health-and-cyber-ai': ['cyber-security', 'privacy-data'],
  cyber: ['cyber-security'],
  cybersecurity: ['cyber-security'],
  'cyber-security': ['cyber-security'],
};

const JURISDICTION_ALIASES: Readonly<Record<string, string>> = {
  cth: 'federal',
  commonwealth: 'federal',
  aus: 'federal',
  fed: 'federal',
};

export function parseScopeParams(searchParams: URLSearchParams): PackScopeParams {
  const splitList = (...keys: string[]) =>
    Array.from(
      new Set(
        keys
          .flatMap((key) => searchParams.getAll(key))
          .flatMap((value) => value.split(','))
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    );

  const packParam = searchParams.get('pack')?.trim().toLowerCase();
  const packKind =
    packParam === 'court' || packParam === 'court_pack' ? 'court_pack' : 'organisation_pack';

  const audienceSet = new Set<string>();
  const themeSet = new Set<string>();

  for (const rawWho of splitList('who')) {
    const normalized = rawWho.toLowerCase();
    const mappedThemes = SECTOR_THEME_ALIASES[normalized];
    if (mappedThemes) {
      for (const theme of mappedThemes) themeSet.add(theme);
      continue;
    }
    const mappedAudiences = AUDIENCE_ALIASES[normalized];
    if (mappedAudiences) {
      for (const audience of mappedAudiences) audienceSet.add(audience);
      continue;
    }
    audienceSet.add(rawWho);
  }

  for (const rawSector of splitList('sector')) {
    const normalized = rawSector.toLowerCase();
    const mappedThemes = SECTOR_THEME_ALIASES[normalized];
    if (mappedThemes) {
      for (const theme of mappedThemes) themeSet.add(theme);
      continue;
    }
    const mappedAudiences = AUDIENCE_ALIASES[normalized];
    if (mappedAudiences) {
      for (const audience of mappedAudiences) audienceSet.add(audience);
      continue;
    }
    themeSet.add(normalized);
  }

  for (const rawTheme of splitList('theme', 'themes')) {
    const normalized = rawTheme.toLowerCase();
    const mappedThemes = SECTOR_THEME_ALIASES[normalized];
    if (mappedThemes) {
      for (const theme of mappedThemes) themeSet.add(theme);
      continue;
    }
    themeSet.add(normalized);
  }

  const jurisdictions = Array.from(
    new Set(
      splitList('j', 'where').map((value) => {
        const lower = value.toLowerCase();
        return JURISDICTION_ALIASES[lower] ?? lower;
      }),
    ),
  );

  const themes = Array.from(themeSet);

  return {
    packKind,
    audiences: Array.from(audienceSet),
    jurisdictions,
    policyIds: splitList('policies'),
    ...(themes.length > 0 ? { themes } : {}),
  };
}

export function selectPackScope(
  catalog: AuditCatalog,
  params: PackScopeParams,
): SelectedPackScope {
  const scopeMap = new Map(catalog.ruleScopes.map((scope) => [scope.policyId, scope]));
  const themes = params.themes ?? [];

  const policies = catalog.policies.filter((policy) => {
    if (params.policyIds.length > 0) {
      return params.policyIds.includes(policy.id);
    }
    if (params.packKind === 'court_pack') {
      return policy.type === 'practice_note';
    }
    if (
      params.jurisdictions.length > 0 &&
      policy.jurisdiction !== 'federal' &&
      !params.jurisdictions.includes(policy.jurisdiction)
    ) {
      return false;
    }
    if (themes.length > 0 && !policy.themes.some((theme) => themes.includes(theme))) {
      return false;
    }
    if (params.audiences.length === 0) {
      return true;
    }
    const scope = scopeMap.get(policy.id);
    if (!scope || scope.kind !== 'rule' || !scope.appliesTo) {
      return false;
    }
    return scope.appliesTo.some(
      (audience) =>
        UNIVERSAL_AUDIENCE_KEYS.has(audience) || params.audiences.includes(audience),
    );
  });

  const selectedIds = new Set(policies.map((policy) => policy.id));
  const scopesByPolicyId: Record<string, AuditRuleScope> = {};
  for (const policy of policies) {
    const scope = scopeMap.get(policy.id);
    if (scope) scopesByPolicyId[policy.id] = scope;
  }

  const obligations = catalog.obligations.filter((obligation) =>
    selectedIds.has(obligation.policyId),
  );

  return { policies, scopesByPolicyId, obligations };
}

export async function fetchAuditCatalog(
  catalogUrl = process.env.POLICAI_CATALOG_URL ?? 'https://policai.org/data/audit-catalog.json',
  fetchImpl: typeof fetch = fetch,
): Promise<AuditCatalog> {
  const response = await fetchImpl(catalogUrl, {
    headers: { Accept: 'application/json' },
    next: { revalidate: 900 },
  } as RequestInit);
  if (!response.ok) {
    throw new Error(`Failed to fetch Policai audit catalog (${response.status})`);
  }
  return (await response.json()) as AuditCatalog;
}
