import { JURISDICTIONS, TIERS, type Jurisdiction, type TierKey } from './sector-data';

export type SectorDirectoryState = {
  q: string;
  jurisdiction: Jurisdiction | '';
  tier: TierKey | '';
  onlyMonitored: boolean;
};

export type SectorDirectoryParams = {
  [key: string]: string | string[] | undefined;
};

function paramValue(params: URLSearchParams, key: string): string | undefined {
  const value = params.getAll(key);
  return value.length ? value[0] : undefined;
}

export function sectorDirectoryParamsFromUrl(params: URLSearchParams): SectorDirectoryState {
  return parseSectorDirectoryState({
    q: paramValue(params, 'q'),
    j: paramValue(params, 'j'),
    tier: paramValue(params, 'tier'),
    monitored: paramValue(params, 'monitored'),
  });
}

const TIER_KEYS = new Set<string>(TIERS.map((t) => t.key));
const JURISDICTION_KEYS = new Set<string>(JURISDICTIONS);

export const EMPTY_SECTOR_STATE: SectorDirectoryState = {
  q: '',
  jurisdiction: '',
  tier: '',
  onlyMonitored: false,
};

export function parseSectorDirectoryState(params: SectorDirectoryParams): SectorDirectoryState {
  const first = (key: string) => (Array.isArray(params[key]) ? params[key][0] : params[key]);
  const q = first('q')?.trim().slice(0, 200) ?? '';
  const jurisdiction = first('j');
  const tier = first('tier');
  return {
    q,
    jurisdiction: jurisdiction && JURISDICTION_KEYS.has(jurisdiction) ? (jurisdiction as Jurisdiction) : '',
    tier: tier && TIER_KEYS.has(tier) ? (tier as TierKey) : '',
    onlyMonitored: first('monitored') === '1',
  };
}

export function sectorDirectoryHref(state: SectorDirectoryState): string {
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  if (state.jurisdiction) params.set('j', state.jurisdiction);
  if (state.tier) params.set('tier', state.tier);
  if (state.onlyMonitored) params.set('monitored', '1');
  return params.size ? `?${params}` : '';
}