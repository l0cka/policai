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
}

export interface SelectedPackScope {
  policies: AuditCatalogPolicy[];
  scopesByPolicyId: Record<string, AuditRuleScope>;
  obligations: AuditObligation[];
}

export function parseScopeParams(searchParams: URLSearchParams): PackScopeParams {
  const splitList = (key: string) =>
    Array.from(
      new Set(
        searchParams
          .getAll(key)
          .flatMap((value) => value.split(','))
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    );

  const packParam = searchParams.get('pack');
  const packKind = packParam === 'court' ? 'court_pack' : 'organisation_pack';

  return {
    packKind,
    audiences: splitList('who'),
    jurisdictions: splitList('j'),
    policyIds: splitList('policies'),
  };
}

export function selectPackScope(
  catalog: AuditCatalog,
  params: PackScopeParams,
): SelectedPackScope {
  const scopeMap = new Map(catalog.ruleScopes.map((scope) => [scope.policyId, scope]));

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
