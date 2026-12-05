import type { DevelopmentStream } from '@/lib/development-streams';

export interface DevelopmentsFilterState {
  search: string;
  jurisdiction: string;
  stream: 'all' | DevelopmentStream;
}

export interface DevelopmentsFilterTarget {
  id: string;
  title: string;
  summary?: string;
  sourceName: string;
  jurisdiction: string;
}

export type DevelopmentRecoveryKey = 'search' | 'jurisdiction' | 'stream';

export interface DevelopmentRecovery {
  key: DevelopmentRecoveryKey;
  label: string;
  count: number;
}

const DEVELOPMENT_RECOVERY_KEYS: DevelopmentRecoveryKey[] = [
  'search',
  'jurisdiction',
  'stream',
];

const RECOVERY_LABELS: Record<DevelopmentRecoveryKey, string> = {
  search: 'Clear search',
  jurisdiction: 'Show all jurisdictions',
  stream: 'Show all streams',
};

function isRecoveryKeyActive(
  key: DevelopmentRecoveryKey,
  filters: DevelopmentsFilterState,
): boolean {
  return key === 'search' ? filters.search.length > 0 : filters[key] !== 'all';
}

export function developmentMatchesFilters(
  item: DevelopmentsFilterTarget,
  filters: DevelopmentsFilterState,
  streamById: Record<string, DevelopmentStream>,
): boolean {
  const needle = filters.search.trim().toLowerCase();
  const matchesSearch =
    needle.length === 0 ||
    item.title.toLowerCase().includes(needle) ||
    item.summary?.toLowerCase().includes(needle) ||
    item.sourceName.toLowerCase().includes(needle);
  const matchesJurisdiction =
    filters.jurisdiction === 'all' || item.jurisdiction === filters.jurisdiction;
  const matchesStream =
    filters.stream === 'all' || streamById[item.id] === filters.stream;
  return matchesSearch && matchesJurisdiction && matchesStream;
}

export function suggestDevelopmentsRecoveries(
  items: readonly DevelopmentsFilterTarget[],
  filters: DevelopmentsFilterState,
  streamById: Record<string, DevelopmentStream>,
): DevelopmentRecovery[] {
  const activeKeys = DEVELOPMENT_RECOVERY_KEYS.filter((key) =>
    isRecoveryKeyActive(key, filters),
  );
  if (activeKeys.length < 2) return [];
  const candidates: DevelopmentRecovery[] = [];
  for (const key of activeKeys) {
    const relaxed: DevelopmentsFilterState = {
      search: key === 'search' ? '' : filters.search,
      jurisdiction: key === 'jurisdiction' ? 'all' : filters.jurisdiction,
      stream: key === 'stream' ? 'all' : filters.stream,
    };
    const count = items.filter((item) =>
      developmentMatchesFilters(item, relaxed, streamById),
    ).length;
    if (count > 0) {
      candidates.push({ key, label: RECOVERY_LABELS[key], count });
    }
  }
  return candidates.sort(
    (a, b) =>
      b.count - a.count ||
      DEVELOPMENT_RECOVERY_KEYS.indexOf(a.key) -
        DEVELOPMENT_RECOVERY_KEYS.indexOf(b.key),
  );
}