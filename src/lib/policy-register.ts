import { LEGISLATIVE_STAGE_NAMES, legislativeStage, type LegislativeStage } from '@/lib/legislation/overview';
import { datesWithoutSources, statusOnly, type StatusOnly } from '@/lib/client-records';
import { getThemeLabel, isThemeId, type ThemeId } from '@/lib/themes';
import {
  JURISDICTION_NAMES, POLICY_TYPE_NAMES, POLICY_STATUS_NAMES,
  getJurisdictionName, getPolicyTypeName, getPolicyStatusName, getPrimaryPolicyDate,
  type Policy,
} from '@/types';

/**
 * A policy as the register's client components receive it. The full text and
 * summary stay on the server: serialised into the home page with the source
 * evidence, they were most of its HTML.
 */
export type RegisterPolicy = StatusOnly<Omit<Policy, 'content' | 'aiSummary'>>;

export function toRegisterPolicy({ content, aiSummary, ...policy }: Policy): RegisterPolicy {
  return statusOnly({ ...policy, dates: datesWithoutSources(policy.dates) });
}

export type PolicySortField = 'title' | 'jurisdiction' | 'type' | 'status' | 'effectiveDate';
export type PolicySortDirection = 'asc' | 'desc';
export type PolicyViewMode = 'table' | 'list';
export const REGISTER_PAGE_SIZE = 25;

/** Research state is owned by the browser URL, never by the result renderer. */
export interface RegisterState {
  search: string;
  jurisdictions: string[];
  types: string[];
  statuses: string[];
  stages: string[];
  themes: ThemeId[];
  sortField: PolicySortField;
  sortDirection: PolicySortDirection;
  viewMode: PolicyViewMode;
  page: number;
}

const sortFields = ['title', 'jurisdiction', 'type', 'status', 'effectiveDate'];
const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

export function parseRegisterState(params: URLSearchParams): RegisterState {
  const selected = (key: string, names: object) => [...new Set(
    params.getAll(key).flatMap(value => value.split(',')).filter(value => own(names, value) && value !== 'trashed'),
  )];
  const [field, direction] = (params.get('sort') ?? '').split(':');
  const validSort = sortFields.includes(field) && ['asc', 'desc'].includes(direction);
  const page = Number(params.get('page') ?? 1);
  return {
    search: params.get('q') ?? '',
    jurisdictions: selected('jurisdiction', JURISDICTION_NAMES),
    types: selected('type', POLICY_TYPE_NAMES),
    statuses: selected('status', POLICY_STATUS_NAMES),
    stages: selected('stage', LEGISLATIVE_STAGE_NAMES),
    themes: [...new Set(params.getAll('theme').flatMap(value => value.split(',')).filter(isThemeId))],
    sortField: validSort ? field as PolicySortField : 'effectiveDate',
    sortDirection: validSort ? direction as PolicySortDirection : 'desc',
    viewMode: params.get('view') === 'table' ? 'table' : 'list',
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

export function registerParams(state: RegisterState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.search) params.set('q', state.search);
  if (state.jurisdictions.length) params.set('jurisdiction', state.jurisdictions.join(','));
  if (state.types.length) params.set('type', state.types.join(','));
  if (state.statuses.length) params.set('status', state.statuses.join(','));
  if (state.stages.length) params.set('stage', state.stages.join(','));
  if (state.themes.length) params.set('theme', state.themes.join(','));
  if (state.sortField !== 'effectiveDate' || state.sortDirection !== 'desc') params.set('sort', `${state.sortField}:${state.sortDirection}`);
  if (state.viewMode !== 'list') params.set('view', state.viewMode);
  if (state.page > 1) params.set('page', String(state.page));
  return params;
}

export function updateRegisterState(state: RegisterState, patch: Partial<RegisterState>): RegisterState {
  const criteria = ['search', 'jurisdictions', 'types', 'statuses', 'stages', 'themes', 'sortField', 'sortDirection'] as const;
  const resetPage = criteria.some(key => key in patch && JSON.stringify(patch[key]) !== JSON.stringify(state[key]));
  return { ...state, ...patch, page: resetPage ? 1 : patch.page ?? state.page };
}

/** A legislative record's stage, for the register's stage filter. */
export function topThemes(
  policies: readonly Pick<RegisterPolicy, 'themes'>[],
  limit: number,
): { theme: ThemeId; count: number }[] {
  const counts = new Map<ThemeId, number>();
  for (const policy of policies) {
    for (const theme of policy.themes) counts.set(theme, (counts.get(theme) ?? 0) + 1);
  }
  return [...counts]
    .map(([theme, count]) => ({ theme, count }))
    .sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme))
    .slice(0, limit);
}

export function registerStage(policy: RegisterPolicy): string | null {
  return policy.legislative ? legislativeStage({ ...policy, legislative: policy.legislative }) : null;
}

export function selectRegisterPolicies<P extends RegisterPolicy>(policies: P[], state: RegisterState): P[] {
  const query = state.search.trim().toLowerCase();
  const label = (policy: RegisterPolicy): string => {
    switch (state.sortField) {
      case 'jurisdiction': return getJurisdictionName(policy.jurisdiction);
      case 'type': return getPolicyTypeName(policy.type);
      case 'status': return getPolicyStatusName(policy.status);
      case 'effectiveDate': {
        const date = getPrimaryPolicyDate(policy).date;
        return date instanceof Date ? date.toISOString() : date;
      }
      default: return policy.title;
    }
  };
  return policies.filter(policy =>
    (!query || [policy.title, policy.description, ...policy.tags, ...policy.agencies].some(value => value.toLowerCase().includes(query))) &&
    (!state.jurisdictions.length || state.jurisdictions.includes(policy.jurisdiction)) &&
    (!state.types.length || state.types.includes(policy.type)) &&
    (!state.statuses.length || state.statuses.includes(policy.status)) &&
    (!state.stages.length || state.stages.includes(registerStage(policy) ?? '')) &&
    (!state.themes.length || state.themes.some((theme) => policy.themes.includes(theme))),
  ).sort((a, b) => {
    const comparison = label(a).localeCompare(label(b), 'en-AU') || a.id.localeCompare(b.id);
    return state.sortDirection === 'asc' ? comparison : -comparison;
  });
}

type RelaxationDimension = 'search' | 'jurisdictions' | 'themes' | 'types' | 'statuses' | 'stages';

export interface FilterRelaxation {
  dimension: RelaxationDimension;
  label: string;
  count: number;
  patch: Partial<RegisterState>;
}

const RELAXATION_LIMIT = 4;
const RELAXATION_ORDER: RelaxationDimension[] = ['search', 'jurisdictions', 'themes', 'types', 'statuses', 'stages'];
const RELAXATION_PLURALS = {
  jurisdictions: 'jurisdictions',
  themes: 'themes',
  types: 'policy types',
  statuses: 'statuses',
  stages: 'legislative stages',
} as const;

function relaxationLabel<V extends string>(values: readonly V[], plural: string, name: (value: V) => string): string {
  return values.length === 1 ? `Remove ${name(values[0])}` : `Clear ${plural}`;
}

export function suggestFilterRelaxations(
  policies: readonly RegisterPolicy[],
  state: RegisterState,
  limit = RELAXATION_LIMIT,
): FilterRelaxation[] {
  const rows: RegisterPolicy[] = [...policies];
  const candidates: FilterRelaxation[] = [];
  const consider = (dimension: RelaxationDimension, label: string, patch: Partial<RegisterState>) => {
    const count = selectRegisterPolicies(rows, { ...state, ...patch }).length;
    if (count > 0) candidates.push({ dimension, label, count, patch });
  };
  if (state.search.trim()) {
    consider('search', 'Clear search', { search: '' });
  }
  if (state.jurisdictions.length) {
    consider(
      'jurisdictions',
      relaxationLabel(state.jurisdictions, RELAXATION_PLURALS.jurisdictions, getJurisdictionName),
      { jurisdictions: [] },
    );
  }
  if (state.themes.length) {
    consider(
      'themes',
      relaxationLabel(state.themes, RELAXATION_PLURALS.themes, getThemeLabel),
      { themes: [] },
    );
  }
  if (state.types.length) {
    consider(
      'types',
      relaxationLabel(state.types, RELAXATION_PLURALS.types, getPolicyTypeName),
      { types: [] },
    );
  }
  if (state.statuses.length) {
    consider(
      'statuses',
      relaxationLabel(state.statuses, RELAXATION_PLURALS.statuses, getPolicyStatusName),
      { statuses: [] },
    );
  }
  if (state.stages.length) {
    consider(
      'stages',
      relaxationLabel(state.stages, RELAXATION_PLURALS.stages, stage => LEGISLATIVE_STAGE_NAMES[stage as LegislativeStage]),
      { stages: [] },
    );
  }
  return candidates
    .sort((a, b) => b.count - a.count || RELAXATION_ORDER.indexOf(a.dimension) - RELAXATION_ORDER.indexOf(b.dimension))
    .slice(0, limit);
}
