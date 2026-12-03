'use client';

import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown, List, Search, Table2 } from 'lucide-react';
import { FollowControl } from '@/components/follow-control';
import { FilterControls, type FilterGroup } from '@/components/filter-sidebar';
import { PolicyPreview } from '@/components/policy-preview';
import { PolicyTable } from '@/components/policy-table';
import { LEGISLATIVE_STAGE_NAMES } from '@/lib/legislation/overview';
import { registerParams, registerStage, type RegisterPolicy, selectRegisterPolicies, updateRegisterState, type PolicySortDirection, type PolicySortField, type PolicyViewMode } from '@/lib/policy-register';
import { getThemeLabel, type ThemeId } from '@/lib/themes';
import { useRegisterState } from '@/hooks/use-register-state';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { upcomingDateCountdown, type UpcomingPolicyDate } from '@/lib/this-week';
import {
  JURISDICTION_NAMES,
  POLICY_STATUS_NAMES,
  POLICY_TYPE_NAMES,
  getJurisdictionName,
  type Jurisdiction,
  type Policy,
} from '@/types';
import { cn } from '@/lib/utils';

interface PolicyBrowserProps {
  policies: RegisterPolicy[];
  upcomingDates?: UpcomingPolicyDate[];
  deadlinesRail?: ReactNode;
  analysisHero?: ReactNode;
  today?: string;
}

const DISCOVERY_THEMES = ['legal-practice', 'public-sector'] as const satisfies readonly ThemeId[];

function toggleFilter(value: string, current: string[], setter: (values: string[]) => void) {
  setter(current.includes(value) ? current.filter(item => item !== value) : [...current, value]);
}

function ViewToggle({
  value,
  onChange,
}: {
  value: PolicyViewMode;
  onChange: (value: PolicyViewMode) => void;
}) {
  return (
    <div
      className="inline-flex h-11 overflow-hidden rounded-[var(--radius-control)] border border-[var(--rule-hair)] bg-card"
      role="group"
      aria-label="Policy view"
    >
      <button
        type="button"
        onClick={() => onChange('table')}
        aria-pressed={value === 'table'}
        className={cn(
          'inline-flex min-w-20 items-center justify-center gap-2 px-3 text-xs font-medium transition-colors duration-[var(--dur-fast)]',
          value === 'table'
            ? 'bg-[var(--selected-bg)] text-[var(--selected-fg)]'
            : 'text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground',
        )}
      >
        <Table2 className="h-4 w-4" strokeWidth={1.8} />
        Table
      </button>
      <button
        type="button"
        onClick={() => onChange('list')}
        aria-pressed={value === 'list'}
        className={cn(
          'inline-flex min-w-20 items-center justify-center gap-2 border-l border-[var(--rule-hair)] px-3 text-xs font-medium transition-colors duration-[var(--dur-fast)]',
          value === 'list'
            ? 'bg-[var(--selected-bg)] text-[var(--selected-fg)]'
            : 'text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground',
        )}
      >
        <List className="h-4 w-4" strokeWidth={1.8} />
        List
      </button>
    </div>
  );
}

export function PolicyBrowser({
  policies,
  upcomingDates = [],
  deadlinesRail,
  analysisHero,
  today,
}: PolicyBrowserProps) {
  const [state, updateState] = useRegisterState();
  const { search, jurisdictions, types, statuses, stages, themes, viewMode, sortField, sortDirection, page } = state;
  const setSearch = (search: string) => updateState({ search });
  const setJurisdictions = (jurisdictions: string[]) => updateState({ jurisdictions });
  const setTypes = (types: string[]) => updateState({ types });
  const setStatuses = (statuses: string[]) => updateState({ statuses });
  const setStages = (stages: string[]) => updateState({ stages });
  const setViewMode = (viewMode: PolicyViewMode) => updateState({ viewMode });
  const deferredState = useDeferredValue(state);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleSearchShortcut);
    return () => window.removeEventListener('keydown', handleSearchShortcut);
  }, []);

  const filteredPolicies = useMemo(() => selectRegisterPolicies(policies, deferredState), [policies, deferredState]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewed = filteredPolicies.find((policy) => policy.id === previewId) ?? null;
  const closePreview = () => {
    const opener = document.querySelector<HTMLElement>(`[data-preview-for=${JSON.stringify(previewId)}]`);
    setPreviewId(null);
    opener?.focus();
  };

  const countFor = (
    key: keyof Pick<Policy, 'jurisdiction' | 'type' | 'status'>,
    value: string,
  ) => policies.filter((policy) => policy[key] === value).length;

  const allFilterGroups: FilterGroup[] = [
    {
      id: 'jurisdiction',
      label: 'Jurisdiction',
      selectedValues: jurisdictions,
      onToggle: (value) => toggleFilter(value, jurisdictions, setJurisdictions),
      options: Object.entries(JURISDICTION_NAMES)
        .map(([value, label]) => ({
          value,
          label,
          count: countFor('jurisdiction', value),
        }))
        .filter((option) => option.count > 0),
    },
    {
      id: 'type',
      label: 'Policy type',
      selectedValues: types,
      onToggle: (value) => toggleFilter(value, types, setTypes),
      options: Object.entries(POLICY_TYPE_NAMES)
        .map(([value, label]) => ({
          value,
          label,
          count: countFor('type', value),
        }))
        .filter((option) => option.count > 0),
    },
    {
      id: 'status',
      label: 'Status',
      selectedValues: statuses,
      onToggle: (value) => toggleFilter(value, statuses, setStatuses),
      options: Object.entries(POLICY_STATUS_NAMES)
        .filter(([value]) => value !== 'trashed')
        .map(([value, label]) => ({
          value,
          label,
          count: countFor('status', value),
        }))
        .filter((option) => option.count > 0),
    },
    {
      id: 'stage',
      label: 'Legislative stage',
      selectedValues: stages,
      onToggle: (value) => toggleFilter(value, stages, setStages),
      options: Object.entries(LEGISLATIVE_STAGE_NAMES)
        .map(([value, label]) => ({
          value,
          label,
          count: policies.filter((policy) => registerStage(policy) === value).length,
        }))
        .filter((option) => option.count > 0),
    },
  ];
  const filterGroups = allFilterGroups.filter((group) => group.options.length > 0);

  const activeFilterCount =
    jurisdictions.length + types.length + statuses.length + stages.length + themes.length;
  const hasActiveFilters = activeFilterCount > 0;
  const clearFilters = () => updateState({ jurisdictions: [], types: [], statuses: [], stages: [], themes: [] });
  const resetSearch = () => {
    updateState({ search: '', jurisdictions: [], types: [], statuses: [], stages: [], themes: [] });
    searchRef.current?.focus();
  };
  const themeHref = (theme: ThemeId) => {
    const params = registerParams(updateRegisterState(state, { themes: [theme] }));
    const query = params.toString();
    return query ? `/?${query}` : '/';
  };
  const handleSort = (field: PolicySortField) => updateState({
    sortField: field,
    sortDirection: sortField === field ? (sortDirection === 'asc' ? 'desc' : 'asc') : field === 'effectiveDate' ? 'desc' : 'asc',
  });
  const handleMobileSort = (value: string) => {
    const [sortField, sortDirection] = value.split(':') as [PolicySortField, PolicySortDirection];
    updateState({ sortField, sortDirection });
  };

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    document
      .getElementById('policy-register')
      ?.scrollIntoView({ behavior: 'smooth' });
  };

  const jurisdictionShortcuts = (className: string, countClassName: string) =>
    filterGroups[0].options.map((option) => (
      <button
        key={option.value}
        type="button"
        aria-pressed={jurisdictions.includes(option.value)}
        onClick={() => toggleFilter(option.value, jurisdictions, setJurisdictions)}
        className={className}
      >
        <span>{option.label}</span>
        <span className={countClassName}>{option.count}</span>
      </button>
    ));

  return (
    <div className="editorial-register container mx-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      {analysisHero}
      <div className="mb-4">
        <h1 className="register-title">Australian AI policy.</h1>
        <p className="mt-2 max-w-[60ch] text-sm leading-6 text-muted-foreground">
          Find Australian AI policies, regulation and court guidance. Go
          straight to the source.
        </p>
      </div>
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-8">
        <section
          id="policy-register"
          aria-labelledby="policy-register-heading"
          className="min-w-0 scroll-mt-20"
        >
          <h2 id="policy-register-heading" className="sr-only">Policy register</h2>
          <form role="search" onSubmit={handleSearchSubmit}>
            <label className="sr-only" htmlFor="register-search">
              Search policies, agencies or topics
            </label>
            <div className="flex h-12 sm:h-13 items-center gap-3 rounded-[var(--radius-control)] border border-[var(--rule)] bg-card px-3.5 sm:px-4 shadow-[var(--shadow-raise)] transition-colors duration-[var(--dur-fast)] focus-within:border-primary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
              <Search
                className="h-4.5 w-4.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                id="register-search"
                ref={searchRef}
                type="search"
                placeholder="Search policies, agencies or topics…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
              <kbd className="hidden whitespace-nowrap rounded-[var(--radius-control)] border border-[var(--rule-hair)] bg-muted/60 px-1.5 py-0.5 font-sans text-xs text-muted-foreground sm:block">
                Ctrl / ⌘ K
              </kbd>
            </div>
          </form>
          <div
            role="group"
            aria-label="Browse by jurisdiction"
            className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 xl:hidden"
          >
            {jurisdictionShortcuts(
              'inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] border border-[var(--rule-hair)] bg-card px-3 text-xs text-muted-foreground transition-colors duration-[var(--dur-fast)] hover:border-[var(--rule)] hover:bg-[var(--row-hover)] hover:text-foreground aria-pressed:border-primary/40 aria-pressed:bg-secondary aria-pressed:font-medium aria-pressed:text-primary',
              'text-[length:var(--type-label)] tabular-nums opacity-80',
            )}
          </div>
          <div
            role="group"
            aria-label="Register filters"
            className="relative my-3 flex flex-wrap items-center gap-2"
          >
            {filterGroups.map((group) => {
              const selectedCount = group.selectedValues.length;
              return (
                <details
                  key={group.id}
                  name="register-filter"
                  className="editorial-filter"
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.currentTarget.open = false;
                      event.currentTarget.querySelector('summary')?.focus();
                    }
                  }}
                >
                  <summary
                    className={cn(
                      'flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-[var(--radius-control)] border px-3 text-xs transition-colors duration-[var(--dur-fast)]',
                      selectedCount > 0
                        ? 'border-primary/40 bg-secondary font-medium text-primary'
                        : 'border-[var(--rule-hair)] bg-card text-foreground hover:border-[var(--rule)] hover:bg-[var(--row-hover)]',
                    )}
                  >
                    {group.label}
                    {selectedCount ? ` (${selectedCount})` : ''}
                    <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                  </summary>
                  <div className="editorial-filter-options">
                    <FilterControls
                      groups={[group]}
                      onClear={clearFilters}
                      hasActiveFilters={false}
                    />
                  </div>
                </details>
              );
            })}
            {(hasActiveFilters || search) && (
              <button
                type="button"
                onClick={resetSearch}
                className="min-h-11 px-2 text-xs font-medium text-primary underline underline-offset-4 hover:no-underline"
              >
                Clear search and filters
              </button>
            )}
            <Link
              href="/following"
              className="inline-flex min-h-11 items-center px-2 text-xs font-medium text-primary underline underline-offset-4 hover:no-underline"
            >
              Following
            </Link>
          </div>
          {hasActiveFilters && (
            <div className="mb-4 flex flex-wrap gap-2">
              {filterGroups.flatMap((group) =>
                group.options
                  .filter((option) =>
                    group.selectedValues.includes(option.value),
                  )
                  .map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-label={`Remove filter: ${option.label}`}
                      onClick={() => group.onToggle(option.value)}
                      className="inline-flex min-h-11 items-center gap-2.5 rounded-[var(--radius-control)] border border-primary/35 bg-secondary px-3 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary hover:bg-primary hover:text-primary-foreground"
                    >
                      {option.label}
                      <span aria-hidden="true" className="text-sm leading-none">×</span>
                    </button>
                  )),
              )}
              {themes.map((theme) => (
                <button
                  key={theme}
                  type="button"
                  aria-label={`Remove filter: ${getThemeLabel(theme)}`}
                  onClick={() => updateState({ themes: themes.filter((item) => item !== theme) })}
                  className="inline-flex min-h-11 items-center gap-2.5 rounded-[var(--radius-control)] border border-primary/35 bg-secondary px-3 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary hover:bg-primary hover:text-primary-foreground"
                >
                  {getThemeLabel(theme)}
                  <span aria-hidden="true" className="text-sm leading-none">×</span>
                </button>
              ))}
              {jurisdictions.length === 1 ? (
                <FollowControl
                  follow={{ kind: 'jurisdiction', id: jurisdictions[0] as Jurisdiction }}
                  label={getJurisdictionName(jurisdictions[0] as Jurisdiction)}
                />
              ) : null}
              {themes.length === 1 ? (
                <FollowControl
                  follow={{ kind: 'theme', id: themes[0] }}
                  label={getThemeLabel(themes[0])}
                />
              ) : null}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule-hair)] pb-3">
            <p id="register-results" tabIndex={-1} role="status" className="scroll-mt-20 text-sm text-muted-foreground tabular">
              {filteredPolicies.length}{' '}
              {filteredPolicies.length === 1 ? 'policy' : 'policies'}
              {search ? ` matching “${search}”` : ' in the register'}
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="sr-only">Sort policies</span>
                <select
                  value={`${sortField}:${sortDirection}`}
                  onChange={(event) => handleMobileSort(event.target.value)}
                  className="min-h-11 max-w-full rounded-[var(--radius-control)] border border-[var(--rule-hair)] bg-card px-2.5 text-xs text-foreground transition-colors duration-[var(--dur-fast)] hover:border-[var(--rule)] focus:border-primary"
                >
                  <option value="effectiveDate:desc">Key date · newest</option>
                  <option value="effectiveDate:asc">Key date · oldest</option>
                  <option value="title:asc">Title · A–Z</option>
                  <option value="title:desc">Title · Z–A</option>
                  <option value="jurisdiction:asc">Jurisdiction · A–Z</option>
                  <option value="jurisdiction:desc">Jurisdiction · Z–A</option>
                  <option value="type:asc">Policy type · A–Z</option>
                  <option value="type:desc">Policy type · Z–A</option>
                  <option value="status:asc">Status · A–Z</option>
                  <option value="status:desc">Status · Z–A</option>
                </select>
              </label>
              <div className="hidden md:block">
                <ViewToggle value={viewMode} onChange={setViewMode} />
              </div>
              <div className="md:hidden">
                <ViewToggle
                  value={viewMode}
                  onChange={setViewMode}
                />
              </div>
            </div>
          </div>
          <PolicyTable
            policies={filteredPolicies}
            viewMode={viewMode}
            mobileViewMode={viewMode}
            page={page}
            onPageChange={(page) => updateState({ page })}
            onReset={resetSearch}
            sortField={sortField}
            sortDirection={sortDirection}
            onSort={handleSort}
            previewId={previewed?.id ?? null}
            onPreview={(id) => setPreviewId((current) => (current === id ? null : id))}
          />
        </section>
        <aside
          aria-label="Register overview"
          className="border-t border-[var(--rule-hair)] pt-6 xl:self-stretch xl:border-t-0 xl:pt-0"
        >
          {previewed ? (
            <div className="hidden h-full xl:block">
              <PolicyPreview policy={previewed} onClose={closePreview} />
            </div>
          ) : null}
          <div className={cn('space-y-6', previewed && 'xl:hidden')}>
          <section className="hidden xl:block">
            <h2 className="section-title">Browse by jurisdiction</h2>
            <div className="mt-2.5 grid grid-cols-2 gap-x-5 gap-y-0.5 xl:grid-cols-1">
              {jurisdictionShortcuts(
                'flex min-h-10 items-center justify-between gap-3 rounded-[var(--radius-control)] px-2 -mx-2 text-left text-xs text-muted-foreground transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] hover:text-foreground aria-pressed:bg-secondary aria-pressed:font-semibold aria-pressed:text-primary',
                'rounded-[var(--radius-control)] bg-muted/70 px-1.5 py-0.5 text-[length:var(--type-label)] tabular-nums',
              )}
            </div>
          </section>
          <section className="xl:border-t xl:border-[var(--rule-hair)] xl:pt-5">
            <h2 className="section-title">Browse by theme</h2>
            <ul className="mt-2.5 space-y-0.5">
              {DISCOVERY_THEMES.map((theme) => {
                const selected = themes.length === 1 && themes[0] === theme;
                return (
                  <li key={theme}>
                    <a
                      href={themeHref(theme)}
                      aria-current={selected ? 'true' : undefined}
                      onClick={(event) => {
                        if (
                          event.button !== 0 ||
                          event.metaKey ||
                          event.ctrlKey ||
                          event.shiftKey ||
                          event.altKey
                        ) {
                          return;
                        }
                        event.preventDefault();
                        updateState({ themes: [theme] });
                      }}
                      className="flex min-h-11 items-center rounded-[var(--radius-control)] px-2 -mx-2 text-xs text-muted-foreground transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] hover:text-primary aria-[current]:bg-secondary aria-[current]:font-semibold aria-[current]:text-primary"
                    >
                      {getThemeLabel(theme)}
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
          {deadlinesRail}
          {upcomingDates.length > 0 && today ? (
            <section className="border-t border-[var(--rule-hair)] pt-5">
              <h2 className="section-title">Coming up</h2>
              <ul className="mt-3 divide-y divide-[var(--rule-hair)]">
                {upcomingDates.slice(0, 5).map((item) => {
                  const countdown = upcomingDateCountdown(item, today);
                  return (
                    <li
                      key={`${item.policyId}-${item.dateType}-${item.date}`}
                      className="py-2.5 first:pt-0 last:pb-0"
                    >
                      <p className="label text-muted-foreground tabular">
                        {item.label} ·{' '}
                        {formatPolicyDate({ type: item.dateType, date: item.date, precision: item.precision })}
                        {countdown ? ` · ${countdown}` : ''}
                      </p>
                      <Link
                        href={`/policies/${item.policyId}`}
                        className="mt-1 inline-block font-display text-sm leading-snug text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
                      >
                        {item.policyTitle}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <Link
                href="/this-week"
                className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                All upcoming dates <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </section>
          ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
