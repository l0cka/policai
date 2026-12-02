import {
  buildTrackerRows,
  computeDashboardMetrics,
  type FacetBreakdown,
  type JurisdictionStat,
  type TrackerRow,
} from '@/lib/analytics';
import type {
  AuditCatalog,
  AuditCatalogPolicy,
  AuditObligation,
  AuditRuleScope,
  PackScopeParams,
} from '@/lib/catalog';
import { selectPackScope } from '@/lib/catalog';
import {
  getAudienceLabel,
  getJurisdictionLabel,
  getJurisdictionOrder,
  getJurisdictionShortLabel,
  getLegalForceLabel,
  getLegalForceOrder,
  getModalityLabel,
  getModalityOrder,
  getThemeLabel,
} from '@/lib/taxonomy';

export type PackViewMode = 'obligations' | 'instruments';

export interface PackExplorerFilters {
  query: string;
  jurisdiction: string | null;
  legalForce: string | null;
  modality: string | null;
  theme: string | null;
  viewMode: PackViewMode;
}

export interface PackCoverageSummary {
  policyCount: number;
  obligationCount: number;
  instrumentFallbackCount: number;
  jurisdictionCount: number;
  courtCount: number;
  byJurisdiction: Record<string, JurisdictionStat>;
  byLegalForce: FacetBreakdown[];
  byTheme: FacetBreakdown[];
  byModality: FacetBreakdown[];
}

export interface PackInstrumentRow {
  policy: AuditCatalogPolicy;
  ruleScope: AuditRuleScope | null;
  jurisdiction: string;
  legalForce: string;
  themes: string[];
  appliesTo: string[];
  appliesToLabels: string[];
  quote: string;
  locator: string;
  sourceUrl: string;
  sourceContentHash: string;
  obligationCount: number;
  obligations: AuditObligation[];
}

export interface FacetOption {
  key: string;
  label: string;
  count: number;
}

export interface PackAvailableFacets {
  jurisdictions: FacetOption[];
  legalForces: FacetOption[];
  modalities: FacetOption[];
  themes: FacetOption[];
}

export const DEFAULT_PACK_FILTERS: PackExplorerFilters = {
  query: '',
  jurisdiction: null,
  legalForce: null,
  modality: null,
  theme: null,
  viewMode: 'obligations',
};

export const JURISDICTION_COLOR_VARS: Readonly<Record<string, string>> = {
  federal: 'var(--jd-federal)',
  nsw: 'var(--jd-nsw)',
  vic: 'var(--jd-vic)',
  qld: 'var(--jd-qld)',
  wa: 'var(--jd-wa)',
  sa: 'var(--jd-sa)',
  tas: 'var(--jd-tas)',
  act: 'var(--jd-act)',
  nt: 'var(--jd-nt)',
};

const DATE_FORMATTER = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Australia/Sydney',
});

const DATETIME_FORMATTER = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Australia/Sydney',
  timeZoneName: 'short',
});

export function getJurisdictionColorVar(jurisdiction: string): string {
  return JURISDICTION_COLOR_VARS[jurisdiction.toLowerCase()] ?? 'var(--primary)';
}

export function formatAuditDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return DATE_FORMATTER.format(parsed);
}

export function formatAuditDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return DATETIME_FORMATTER.format(parsed);
}

export function computeDaysRemaining(expiresAtIso: string, nowMs: number = Date.now()): number {
  const expiresMs = Date.parse(expiresAtIso);
  if (Number.isNaN(expiresMs)) return 0;
  const diffMs = expiresMs - nowMs;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

export function toggleListValue(list: readonly string[], value: string): string[] {
  if (list.includes(value)) {
    return list.filter((item) => item !== value);
  }
  return [...list, value];
}

export function buildPackTrackerRows(input: {
  policies: readonly AuditCatalogPolicy[];
  scopesByPolicyId: Readonly<Record<string, AuditRuleScope>>;
  obligations: readonly AuditObligation[];
}): TrackerRow[] {
  return buildTrackerRows({
    policies: input.policies,
    ruleScopes: input.scopesByPolicyId,
    obligations: input.obligations,
  });
}

export function buildPackInstrumentRows(input: {
  policies: readonly AuditCatalogPolicy[];
  scopesByPolicyId: Readonly<Record<string, AuditRuleScope>>;
  obligations: readonly AuditObligation[];
}): PackInstrumentRow[] {
  const obligationsByPolicy = new Map<string, AuditObligation[]>();
  for (const obligation of input.obligations) {
    const existing = obligationsByPolicy.get(obligation.policyId);
    if (existing) {
      existing.push(obligation);
    } else {
      obligationsByPolicy.set(obligation.policyId, [obligation]);
    }
  }

  return [...input.policies]
    .map((policy) => {
      const ruleScope = input.scopesByPolicyId[policy.id] ?? null;
      const legalForce =
        ruleScope && ruleScope.kind === 'rule' && ruleScope.legalForce
          ? ruleScope.legalForce
          : 'unscoped';
      const appliesTo =
        ruleScope && ruleScope.kind === 'rule' && ruleScope.appliesTo
          ? ruleScope.appliesTo
          : [];
      const quote =
        ruleScope && ruleScope.kind === 'rule' && ruleScope.scope?.quote
          ? ruleScope.scope.quote
          : ruleScope?.note ?? '';
      const locator =
        ruleScope && ruleScope.kind === 'rule' && ruleScope.scope?.pinpoint
          ? ruleScope.scope.pinpoint
          : 'Instrument scope';
      const sourceUrl =
        (ruleScope && ruleScope.kind === 'rule' ? ruleScope.scope?.url : undefined) ??
        policy.sourceUrl;
      const policyObligations = obligationsByPolicy.get(policy.id) ?? [];

      return {
        policy,
        ruleScope,
        jurisdiction: policy.jurisdiction,
        legalForce,
        themes: policy.themes ?? [],
        appliesTo,
        appliesToLabels: appliesTo.map(getAudienceLabel),
        quote,
        locator,
        sourceUrl,
        sourceContentHash: policy.sourceContentHash,
        obligationCount: policyObligations.length,
        obligations: policyObligations,
      };
    })
    .sort((a, b) => {
      const jurDiff = getJurisdictionOrder(a.jurisdiction) - getJurisdictionOrder(b.jurisdiction);
      if (jurDiff !== 0) return jurDiff;
      const forceDiff = getLegalForceOrder(a.legalForce) - getLegalForceOrder(b.legalForce);
      if (forceDiff !== 0) return forceDiff;
      return a.policy.title.localeCompare(b.policy.title);
    });
}

export function computePackCoverage(input: {
  policies: readonly AuditCatalogPolicy[];
  scopesByPolicyId: Readonly<Record<string, AuditRuleScope>>;
  obligations: readonly AuditObligation[];
}): PackCoverageSummary {
  const rows = buildPackTrackerRows(input);
  const metrics = computeDashboardMetrics(rows, { policies: input.policies });

  const byJurisdiction: Record<string, JurisdictionStat> = {};
  let jurisdictionCount = 0;

  for (const [key, stat] of Object.entries(metrics.byJurisdiction)) {
    if (stat.policyCount > 0) {
      jurisdictionCount += 1;
    }
    byJurisdiction[key] = {
      ...stat,
      total: stat.obligationCount,
    };
  }

  let courtCount = 0;
  for (const policy of input.policies) {
    if (policy.type === 'practice_note') {
      courtCount += 1;
    }
  }

  return {
    policyCount: input.policies.length,
    obligationCount: metrics.totalObligations,
    instrumentFallbackCount: metrics.totalInstrumentFallbacks,
    jurisdictionCount,
    courtCount,
    byJurisdiction,
    byLegalForce: metrics.byLegalForce,
    byTheme: metrics.byTheme,
    byModality: metrics.byModality,
  };
}

export function evaluateScopePreview(
  catalog: AuditCatalog,
  scope: PackScopeParams,
): {
  policies: AuditCatalogPolicy[];
  scopesByPolicyId: Record<string, AuditRuleScope>;
  obligations: AuditObligation[];
  rows: TrackerRow[];
  coverage: PackCoverageSummary;
} {
  const selected = selectPackScope(catalog, scope);
  const rows = buildPackTrackerRows(selected);
  const coverage = computePackCoverage(selected);
  return {
    ...selected,
    rows,
    coverage,
  };
}

function tokenizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function matchesTokens(haystack: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  const lower = haystack.toLowerCase();
  return tokens.every((token) => lower.includes(token));
}

function buildObligationSearchHaystack(row: TrackerRow): string {
  return [
    row.policy.title,
    row.policy.id,
    row.jurisdiction,
    getJurisdictionLabel(row.jurisdiction),
    getJurisdictionShortLabel(row.jurisdiction),
    row.legalForce,
    getLegalForceLabel(row.legalForce),
    row.modality,
    getModalityLabel(row.modality),
    row.actor,
    row.action,
    row.quote,
    row.locator,
    row.sourceContentHash,
    ...row.conditions,
    ...row.exceptions,
    ...row.topics,
    ...row.themes,
    ...row.themes.map(getThemeLabel),
  ].join(' ');
}

function buildInstrumentSearchHaystack(row: PackInstrumentRow): string {
  const obligationText = row.obligations
    .map((ob) =>
      [
        ob.actor,
        ob.action,
        ob.source.quote,
        ob.source.locator,
        ...ob.conditions,
        ...ob.exceptions,
        ...ob.topics,
      ].join(' '),
    )
    .join(' ');

  return [
    row.policy.title,
    row.policy.id,
    row.policy.type,
    row.jurisdiction,
    getJurisdictionLabel(row.jurisdiction),
    getJurisdictionShortLabel(row.jurisdiction),
    row.legalForce,
    getLegalForceLabel(row.legalForce),
    row.quote,
    row.locator,
    row.sourceContentHash,
    row.policy.revisionHash,
    ...row.appliesToLabels,
    ...row.themes,
    ...row.themes.map(getThemeLabel),
    obligationText,
  ].join(' ');
}

export function filterPackObligationRows(
  rows: readonly TrackerRow[],
  filters: Pick<PackExplorerFilters, 'query' | 'jurisdiction' | 'legalForce' | 'modality' | 'theme'>,
): TrackerRow[] {
  const tokens = tokenizeQuery(filters.query);

  return rows.filter((row) => {
    if (row.isInstrumentLevel) return false;
    if (filters.jurisdiction && row.jurisdiction !== filters.jurisdiction) return false;
    if (filters.legalForce && row.legalForce !== filters.legalForce) return false;
    if (filters.modality && row.modality !== filters.modality) return false;
    if (filters.theme && !row.themes.includes(filters.theme)) return false;
    if (tokens.length > 0 && !matchesTokens(buildObligationSearchHaystack(row), tokens)) {
      return false;
    }
    return true;
  });
}

export function filterPackInstrumentRows(
  rows: readonly PackInstrumentRow[],
  filters: Pick<PackExplorerFilters, 'query' | 'jurisdiction' | 'legalForce' | 'modality' | 'theme'>,
): PackInstrumentRow[] {
  const tokens = tokenizeQuery(filters.query);

  return rows.filter((row) => {
    if (filters.jurisdiction && row.jurisdiction !== filters.jurisdiction) return false;
    if (filters.legalForce && row.legalForce !== filters.legalForce) return false;
    if (
      filters.modality &&
      !row.obligations.some((obligation) => obligation.modality === filters.modality)
    ) {
      return false;
    }
    if (filters.theme && !row.themes.includes(filters.theme)) return false;
    if (tokens.length > 0 && !matchesTokens(buildInstrumentSearchHaystack(row), tokens)) {
      return false;
    }
    return true;
  });
}

export function collectAvailableFacets(
  structuredRows: readonly TrackerRow[],
  instrumentRows: readonly PackInstrumentRow[],
): PackAvailableFacets {
  const jurCounts = new Map<string, number>();
  const forceCounts = new Map<string, number>();
  const modCounts = new Map<string, number>();
  const themeCounts = new Map<string, number>();

  for (const row of instrumentRows) {
    jurCounts.set(row.jurisdiction, (jurCounts.get(row.jurisdiction) ?? 0) + 1);
    forceCounts.set(row.legalForce, (forceCounts.get(row.legalForce) ?? 0) + 1);
    for (const theme of row.themes) {
      themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1);
    }
  }

  for (const row of structuredRows) {
    if (row.isInstrumentLevel || !row.modality) continue;
    modCounts.set(row.modality, (modCounts.get(row.modality) ?? 0) + 1);
  }

  const jurisdictions = Array.from(jurCounts.entries())
    .map(([key, count]) => ({
      key,
      label: getJurisdictionLabel(key),
      count,
    }))
    .sort((a, b) => getJurisdictionOrder(a.key) - getJurisdictionOrder(b.key));

  const legalForces = Array.from(forceCounts.entries())
    .map(([key, count]) => ({
      key,
      label: getLegalForceLabel(key),
      count,
    }))
    .sort((a, b) => getLegalForceOrder(a.key) - getLegalForceOrder(b.key));

  const modalities = Array.from(modCounts.entries())
    .map(([key, count]) => ({
      key,
      label: getModalityLabel(key),
      count,
    }))
    .sort((a, b) => getModalityOrder(a.key) - getModalityOrder(b.key));

  const themes = Array.from(themeCounts.entries())
    .map(([key, count]) => ({
      key,
      label: getThemeLabel(key),
      count,
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.label.localeCompare(b.label);
    });

  return { jurisdictions, legalForces, modalities, themes };
}

export function selectSampleObligations(
  rows: readonly TrackerRow[],
  limit: number = 6,
): TrackerRow[] {
  const structured = rows.filter((row) => !row.isInstrumentLevel && row.quote.trim().length > 0);
  const sourcePool =
    structured.length > 0
      ? structured
      : rows.filter((row) => row.quote.trim().length > 0);
  const fallbackPool = sourcePool.length > 0 ? sourcePool : rows;

  const picked: TrackerRow[] = [];
  const seenPolicies = new Set<string>();

  for (const row of fallbackPool) {
    if (picked.length >= limit) break;
    if (seenPolicies.has(row.policyId)) continue;
    seenPolicies.add(row.policyId);
    picked.push(row);
  }

  if (picked.length < limit) {
    const pickedKeys = new Set(picked.map((row) => row.key));
    for (const row of fallbackPool) {
      if (picked.length >= limit) break;
      if (pickedKeys.has(row.key)) continue;
      pickedKeys.add(row.key);
      picked.push(row);
    }
  }

  return picked;
}

export function getModalityTone(modality: string): 'strict' | 'advisory' | 'neutral' {
  if (modality === 'prohibited' || modality === 'must_not' || modality === 'must') {
    return 'strict';
  }
  if (modality === 'should_not' || modality === 'should') {
    return 'advisory';
  }
  return 'neutral';
}
