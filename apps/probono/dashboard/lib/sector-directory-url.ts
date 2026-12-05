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

export function sectorDirectoryUrlFromState(href: string, state: SectorDirectoryState): string {
  const url = new URL(href, 'https://a2j.policai.org');
  const setOrDelete = (key: string, value: string) => {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  };
  setOrDelete('q', state.q);
  setOrDelete('j', state.jurisdiction);
  setOrDelete('tier', state.tier);
  setOrDelete('monitored', state.onlyMonitored ? '1' : '');
  return `${url.pathname}${url.search}${url.hash}`;
}