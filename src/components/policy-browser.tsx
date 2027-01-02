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
import { ArrowUpRight, ChevronDown, List, Search, SlidersHorizontal, Table2 } from 'lucide-react';
import { CopyViewLinkButton } from '@/components/copy-view-link-button';
import { FollowControl } from '@/components/follow-control';
import { FilterSelect } from '@/components/filter-bar';
import { FilterControls, type FilterGroup } from '@/components/filter-sidebar';
import { PolicyPreview } from '@/components/policy-preview';
import { RegisterFilterSheet } from '@/components/register-filter-sheet';
import { PolicyTable } from '@/components/policy-table';
import { LEGISLATIVE_STAGE_NAMES } from '@/lib/legislation/overview';
import { REGISTER_PAGE_SIZE, registerParams, registerStage, type RegisterPolicy, selectRegisterPolicies, suggestFilterRelaxations, topThemes, updateRegisterState, type PolicySortDirection, type PolicySortField, type PolicyViewMode } from '@/lib/policy-register';
import { getThemeLabel, type ThemeId } from '@/lib/themes';
import { useDismissDetailsOnOutsideClick } from '@/hooks/use-dismiss-details-on-outside-click';
import { useRegisterState } from '@/hooks/use-register-state';
import { useSearchShortcut } from '@/hooks/use-search-shortcut';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { smoothScrollBehavior } from '@/lib/scroll';
import { upcomingDateCountdown, type DeadlinesDueSoon, type UpcomingPolicyDate } from '@/lib/this-week';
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
  dueSoon?: DeadlinesDueSoon | null;
  latestAnalysis?: { slug: string; title: string; publishedAt: string } | null;
  today?: string;
}

const DISCOVERY_THEME_COUNT = 6;

function toggleFilter(value: string, current: string[], setter: (values: string[]) => void) {
  setter(current.includes(value) ? current.filter(item => item !== value) : [...current, value]);
}

function DeadlineStrip({ dueSoon }: { dueSoon: DeadlinesDueSoon }) {
  const { count, first } = dueSoon;
  return (
    <Link
      href="/this-week#coming-up"
      className="flex min-h-11 items-center justify-between gap-3 border-b border-[var(--rule-hair)] bg-[var(--status-proposed-bg)] px-4 py-2 text-compact text-foreground transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 lg:hidden"
    >
      <span className="min-w-0 truncate">
        <span className="font-medium">
          {count} {count === 1 ? 'deadline' : 'deadlines'} within 14 days
        </span>{' '}
        <span className="text-muted-foreground">
          {count === 1 ? 'on' : 'first'} {formatPolicyDate({ type: first.dateType, date: first.date, precision: first.precision }, { short: true })}
        </span>
      </span>
      <span className="shrink-0 text-xs font-medium text-primary">View</span>
    </Link>
  );
}

function ViewToggle({
  value,
  onChange,
}: {
  value: PolicyViewMode;
  onChange: (value: PolicyViewMode) => void;
}) {
  const option = (mode: PolicyViewMode, label: string, Icon: typeof List) => (
    <button
      type="button"
      onClick={() => onChange(mode)}
      aria-pressed={value === mode}
      className={cn(
        'inline-flex min-h-8 items-center gap-1.5 px-2.5 text-compact font-medium transition-colors duration-[var(--dur-fast)] pointer-coarse:min-h-11',
        value === mode ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground',
      )}
    >
      <Icon className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <div
      className="inline-flex overflow-hidden rounded-md border border-border bg-background"
      role="group"
      aria-label="Policy view"
    >
      {option('list', 'List', List)}
      {option('table', 'Table', Table2)}
    </div>
  );
}

export function PolicyBrowser({
  policies,
  upcomingDates = [],
  deadlinesRail,
  dueSoon,
  latestAnalysis,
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
  useSearchShortcut(searchRef);
  const filterMenusRef = useRef<HTMLDivElement>(null);
  useDismissDetailsOnOutsideClick(filterMenusRef);

  const filteredPolicies = useMemo(() => selectRegisterPolicies(policies, deferredState), [policies, deferredState]);
  const totalPages = Math.ceil(filteredPolicies.length / REGISTER_PAGE_SIZE);
  useEffect(() => {
    if (deferredState !== state) return;
    const lastPage = Math.max(1, totalPages);
    if (page > lastPage) updateState({ page: lastPage });
  }, [state, deferredState, page, totalPages, updateState]);
  const relaxations = useMemo(() => {
    if (filteredPolicies.length > 0) return [];
    const activeFilters =
      deferredState.jurisdictions.length + deferredState.types.length +
      deferredState.statuses.length + deferredState.stages.length + deferredState.themes.length;
    const hasSearch = deferredState.search.trim().length > 0;
    if (activeFilters < 2 && !(hasSearch && activeFilters >= 1)) return [];
    return suggestFilterRelaxations(policies, deferredState);
  }, [policies, deferredState, filteredPolicies.length]);
  const [filtersOpen, setFiltersOpen] = useState(false);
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
  const discoveryThemes = useMemo(() => topThemes(policies, DISCOVERY_THEME_COUNT), [policies]);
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
      ?.scrollIntoView({ behavior: smoothScrollBehavior() });
  };

  const control =
    'min-h-8 rounded-md border border-border bg-background text-compact transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] pointer-coarse:min-h-11';
  const chip =
    'inline-flex min-h-7 items-center gap-2 rounded-full border border-primary/35 bg-secondary px-2.5 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary pointer-coarse:min-h-11';

  return (
    <div className="editorial-register">
      {dueSoon ? <DeadlineStrip dueSoon={dueSoon} /> : null}
      <header className="z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-background px-4 py-2.5 max-md:pb-3 max-md:pt-4 sm:px-5 lg:sticky lg:top-0 lg:rounded-t-[10px]">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] max-md:text-[1.375rem] max-md:leading-7 max-md:tracking-[-0.015em]">Australian AI policy.</h1>
          <p id="register-results" tabIndex={-1} role="status" className="scroll-mt-20 whitespace-nowrap text-xs text-muted-foreground tabular">
            {filteredPolicies.length}{' '}
            {filteredPolicies.length === 1 ? 'policy' : 'policies'}
            {search ? ` matching “${search}”` : ' in the register'}
          </p>
        </div>
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          <form role="search" onSubmit={handleSearchSubmit} className="min-w-[12rem] flex-1 max-md:basis-full lg:max-w-sm">
            <label className="sr-only" htmlFor="register-search">
              Search policies, agencies or topics
            </label>
            <div className={cn(control, 'flex items-center gap-2 px-2.5 focus-within:border-primary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring')}>
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <input
                id="register-search"
                ref={searchRef}
                type="search"
                placeholder="Search policies, agencies or topics…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-8 min-w-0 flex-1 bg-transparent text-compact text-foreground outline-none placeholder:text-muted-foreground pointer-coarse:h-11"
              />
              <kbd className="hidden whitespace-nowrap rounded border border-border px-1 font-sans text-micro text-muted-foreground sm:block">
                Ctrl K
              </kbd>
            </div>
          </form>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setFiltersOpen(true)}
            className={cn(
              control,
              'inline-flex items-center justify-center gap-2 px-3.5 font-medium md:hidden',
              hasActiveFilters && 'border-primary/40 bg-secondary text-primary',
            )}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
          </button>
          <FilterSelect
            label="Sort policies"
            value={`${sortField}:${sortDirection}`}
            onChange={handleMobileSort}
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
          </FilterSelect>
          <div className="max-md:hidden">
            <ViewToggle value={viewMode} onChange={setViewMode} />
          </div>
        </div>
      </header>
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-[var(--rule-hair)] bg-[var(--chrome)]/45 px-4 py-2 text-xs text-muted-foreground max-md:py-0 sm:px-5',
          (hasActiveFilters || search) && 'max-md:hidden',
        )}
      >
        <p className="min-w-0 max-md:hidden">
          Verified Australian federal, state, territory and court AI instruments.
        </p>
        <nav aria-label="Quick start" className="flex flex-wrap items-center gap-x-3 gap-y-1 max-md:w-full max-md:flex-nowrap max-md:justify-between max-md:gap-x-1 max-md:whitespace-nowrap max-md:text-xs max-md:*:[span]:hidden max-md:*:[a]:inline-flex max-md:*:[a]:min-h-11 max-md:*:[a]:items-center">
          <Link href="/rule-finder" className="font-medium text-primary underline-offset-4 hover:underline">
            Find your rules
          </Link>
          <span aria-hidden="true" className="text-[var(--rule)]">·</span>
          <Link href="/guides" className="font-medium text-primary underline-offset-4 hover:underline">
            Sector guides
          </Link>
          <span aria-hidden="true" className="text-[var(--rule)]">·</span>
          <Link href="/search" className="font-medium text-primary underline-offset-4 hover:underline">
            Search clauses
          </Link>
        </nav>
      </div>
      <div
        className={cn(
          'flex flex-wrap items-center gap-2 border-b border-[var(--rule-hair)] px-4 py-2 sm:px-5',
          !hasActiveFilters && !search && 'max-md:hidden',
        )}
      >
        <div ref={filterMenusRef} role="group" aria-label="Register filters" className="relative hidden flex-wrap items-center gap-2 md:flex">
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
                    control,
                    'flex cursor-pointer list-none items-center gap-1.5 px-2.5 font-medium',
                    selectedCount > 0 ? 'border-primary/40 bg-secondary text-primary' : 'text-foreground',
                  )}
                >
                  {group.label}
                  {selectedCount ? ` (${selectedCount})` : ''}
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                </summary>
                <div className="editorial-filter-options">
                  <FilterControls groups={[group]} onClear={clearFilters} hasActiveFilters={false} />
                </div>
              </details>
            );
          })}
        </div>
          {filterGroups.flatMap((group) =>
            group.options
              .filter((option) => group.selectedValues.includes(option.value))
              .map((option) => (
                <button
                  key={`${group.id}-${option.value}`}
                  type="button"
                  aria-label={`Remove filter: ${option.label}`}
                  onClick={() => {
                    group.onToggle(option.value);
                    document.getElementById('register-results')?.focus({ preventScroll: true });
                  }}
                  className={chip}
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
              onClick={() => {
                updateState({ themes: themes.filter((item) => item !== theme) });
                document.getElementById('register-results')?.focus({ preventScroll: true });
              }}
              className={chip}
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
            <FollowControl follow={{ kind: 'theme', id: themes[0] }} label={getThemeLabel(themes[0])} />
          ) : null}
          {hasActiveFilters || search ? (
            <>
              <CopyViewLinkButton className="min-h-7 px-2 text-xs pointer-coarse:min-h-11" />
              <button
                type="button"
                onClick={resetSearch}
                className="min-h-7 px-1 text-xs font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
              >
                Clear search and filters
              </button>
            </>
          ) : null}
      </div>
      <div className={cn(viewMode === 'list' && 'xl:grid xl:grid-cols-[minmax(0,1fr)_380px]')}>
        <section id="policy-register" aria-labelledby="policy-register-heading" className="min-w-0 scroll-mt-20">
          <h2 id="policy-register-heading" className="sr-only">Policy register</h2>
          {viewMode === 'list' && filteredPolicies.length > 0 ? (
            <div
              aria-label="Status key"
              className="hidden flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--rule-hair)] bg-[var(--chrome)]/30 md:flex px-4 py-1.5 text-micro text-muted-foreground sm:px-5"
            >
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full border-2 border-[var(--status-active)] bg-[var(--status-active)]" />
                Active
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full border-2 border-[var(--status-amended)] bg-[var(--status-amended)]" />
                Amended
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full border-2 border-dashed border-[var(--status-proposed)]" />
                Proposed or upcoming
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full border-2 border-[var(--status-repealed)]" />
                Superseded or closed
              </span>
            </div>
          ) : null}
          <PolicyTable
            policies={filteredPolicies}
            viewMode={viewMode}
            page={page}
            onPageChange={(page) => updateState({ page })}
            onReset={resetSearch}
            sortField={sortField}
            sortDirection={sortDirection}
            onSort={handleSort}
            previewId={previewed?.id ?? null}
            onPreview={(id) => setPreviewId((current) => (current === id ? null : id))}
            searchQuery={search.trim()}
            relaxations={relaxations}
            onRelax={updateState}
          />
        </section>
        <aside
          aria-label="Register overview"
          className={cn('border-t border-border', viewMode === 'list' && 'xl:border-l xl:border-t-0')}
        >
          {previewed ? (
            <div className="hidden h-full xl:block">
              <PolicyPreview policy={previewed} onClose={closePreview} />
            </div>
          ) : null}
          <div className={cn('space-y-6 p-5', viewMode === 'list' && 'xl:sticky xl:top-14', previewed && 'xl:hidden')}>
            {latestAnalysis ? (
              <section>
                <h2 className="section-title">Latest analysis</h2>
                <Link
                  href={`/analysis/${latestAnalysis.slug}`}
                  className="mt-2 block text-sm font-medium leading-snug text-foreground underline-offset-4 hover:text-primary hover:underline"
                >
                  {latestAnalysis.title}
                </Link>
                <p className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                  <time dateTime={latestAnalysis.publishedAt} className="tabular">
                    {formatPolicyDate({ type: 'published', date: latestAnalysis.publishedAt, precision: 'day' })}
                  </time>
                  <Link href="/analysis" className="font-medium text-primary underline-offset-4 hover:underline">
                    All analysis
                  </Link>
                </p>
              </section>
            ) : null}
            {deadlinesRail}
            {upcomingDates.length > 0 && today ? (
              <section className="border-t border-[var(--rule-hair)] pt-5">
                <h2 className="section-title">Coming up</h2>
                <ul className="mt-3 divide-y divide-[var(--rule-hair)]">
                  {upcomingDates.slice(0, 5).map((item) => {
                    const countdown = upcomingDateCountdown(item, today);
                    return (
                      <li key={`${item.policyId}-${item.dateType}-${item.date}`} className="py-2.5 first:pt-0 last:pb-0">
                        <p className="label text-muted-foreground tabular">
                          {item.label} ·{' '}
                          {formatPolicyDate({ type: item.dateType, date: item.date, precision: item.precision })}
                          {countdown ? ` · ${countdown}` : ''}
                        </p>
                        <Link
                          href={`/policies/${item.policyId}`}
                          className="mt-1 inline-block text-sm leading-snug text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
                        >
                          {item.policyTitle}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <Link
                  href="/this-week"
                  className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-xs font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
                >
                  All upcoming dates <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </section>
            ) : null}
            <section className="border-t border-[var(--rule-hair)] pt-5">
              <h2 className="section-title">Browse by theme</h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {discoveryThemes.map(({ theme, count }) => {
                  const selected = themes.length === 1 && themes[0] === theme;
                  return (
                    <li key={theme}>
                      <a
                        href={themeHref(theme)}
                        aria-current={selected ? 'true' : undefined}
                        aria-label={`${getThemeLabel(theme)}, ${count} ${count === 1 ? 'record' : 'records'}`}
                        onClick={(event) => {
                          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                          event.preventDefault();
                          updateState({ themes: [theme] });
                        }}
                        className="row-chip inline-flex h-7 hover:text-foreground aria-[current]:border-primary/40 aria-[current]:bg-secondary aria-[current]:text-primary pointer-coarse:h-11"
                      >
                        {getThemeLabel(theme)}
                        <span aria-hidden="true" className="ml-1.5 text-muted-foreground tabular">{count}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
              <Link
                href="/coverage"
                className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-xs font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
              >
                All themes on the coverage map <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </section>
          </div>
        </aside>
      </div>
      {filtersOpen ? (
        <RegisterFilterSheet
          groups={filterGroups}
          resultCount={filteredPolicies.length}
          hasActiveFilters={hasActiveFilters}
          onClear={clearFilters}
          onClose={() => setFiltersOpen(false)}
        />
      ) : null}
    </div>
  );
}
