'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useId, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { PageIntro } from '@/components/layout';
import { FilterBar, FilterSearch, FilterSelect } from '@/components/filter-bar';
import { DOT_TONES, ListRow, RegisterLink, RowDot, reviewLabel } from '@/components/list-row';
import { TabList, tabPanelId, type TabItem } from '@/components/tab-list';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { precisionDateTime } from '@/lib/this-week';
import { JURISDICTION_NAMES, getJurisdictionName } from '@/types';
import type { DevelopmentRow } from '@/lib/development-row';
import { cn } from '@/lib/utils';
import {
  DEVELOPMENT_STREAMS,
  getDevelopmentStreamName,
  type DevelopmentStream,
} from '@/lib/development-streams';
import {
  developmentMatchesFilters,
  suggestDevelopmentsRecoveries,
  type DevelopmentRecovery,
  type DevelopmentRecoveryKey,
  type DevelopmentsFilterState,
} from '@/lib/developments-filters';
import { auDate, sydneyShortDate } from '@/lib/au-date';
import { sydneyCalendarDate } from '@/lib/calendar-date';

type DevelopmentView = 'confirmed' | 'radar';

const DEVELOPMENTS_STATE_EVENT = 'developments-state';

interface DevelopmentsFilters extends DevelopmentsFilterState {
  view: DevelopmentView;
}

const DEFAULT_DEVELOPMENTS_FILTERS: DevelopmentsFilters = {
  view: 'confirmed',
  search: '',
  jurisdiction: 'all',
  stream: 'all',
};

function parseDevelopmentsFilters(
  params: URLSearchParams,
  defaultView: DevelopmentView,
): DevelopmentsFilters {
  const viewParam = params.get('view');
  const view: DevelopmentView =
    viewParam === 'radar'
      ? 'radar'
      : viewParam === 'confirmed' || viewParam === 'verified'
        ? 'confirmed'
        : defaultView;
  const jurisdiction = params.get('jurisdiction') ?? '';
  const stream = params.get('stream') ?? '';
  return {
    view,
    search: params.get('q') ?? '',
    jurisdiction: Object.hasOwn(JURISDICTION_NAMES, jurisdiction) ? jurisdiction : 'all',
    stream: DEVELOPMENT_STREAMS.some((value) => value === stream)
      ? (stream as DevelopmentStream)
      : 'all',
  };
}

function writeDevelopmentsFilters(filters: DevelopmentsFilters, defaultView: DevelopmentView) {
  const url = new URL(window.location.href);
  if (filters.view === defaultView) url.searchParams.delete('view');
  else url.searchParams.set('view', filters.view);
  if (filters.search) url.searchParams.set('q', filters.search);
  else url.searchParams.delete('q');
  if (filters.jurisdiction === 'all') url.searchParams.delete('jurisdiction');
  else url.searchParams.set('jurisdiction', filters.jurisdiction);
  if (filters.stream === 'all') url.searchParams.delete('stream');
  else url.searchParams.set('stream', filters.stream);
  url.hash = '';
  window.history.replaceState(window.history.state, '', url);
  window.dispatchEvent(new Event(DEVELOPMENTS_STATE_EVENT));
}

function subscribeDevelopmentsState(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener('hashchange', onChange);
  window.addEventListener(DEVELOPMENTS_STATE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener(DEVELOPMENTS_STATE_EVENT, onChange);
  };
}

const developmentsStateSnapshot = () => window.location.search + window.location.hash;
const serverDevelopmentsStateSnapshot = () => '';

function splitState(state: string): { query: string; hash: string } {
  const hashIndex = state.indexOf('#');
  if (hashIndex < 0) return { query: state, hash: '' };
  return { query: state.slice(0, hashIndex), hash: state.slice(hashIndex + 1) };
}

function decodeHashId(state: string): string | null {
  const { hash } = splitState(state);
  if (!hash) return null;
  try {
    return decodeURIComponent(hash) || null;
  } catch {
    return null;
  }
}

interface DevelopmentsBrowserProps {
  developments: DevelopmentRow[];
  streamById: Record<string, DevelopmentStream>;
}

function developmentDate(development: DevelopmentRow): string {
  if (!development.publishedAt) return sydneyShortDate(development.detectedAt);
  return formatPolicyDate(
    {
      type: 'published',
      date: development.publishedAt,
      precision: development.publishedAtPrecision ?? 'day',
    },
    { short: true },
  );
}

function developmentDateTime(development: DevelopmentRow): string {
  if (!development.publishedAt) return new Date(development.detectedAt).toISOString();
  return precisionDateTime(
    development.publishedAt,
    development.publishedAtPrecision ?? 'day',
  );
}

function developmentStamp(development: DevelopmentRow): number {
  return new Date(development.publishedAt || development.detectedAt).getTime();
}

function sydneyMonthRank(development: DevelopmentRow): number {
  const month = sydneyCalendarDate(
    new Date(development.publishedAt || development.detectedAt),
  ).slice(0, 7);
  return Number(month.replace('-', ''));
}

function monthKey(development: DevelopmentRow): string {
  return auDate(new Date(development.publishedAt || development.detectedAt), {
    month: 'long',
    year: 'numeric',
    timeZone: 'Australia/Sydney',
  });
}

function compareRadarDevelopments(a: DevelopmentRow, b: DevelopmentRow): number {
  return (
    sydneyMonthRank(b) - sydneyMonthRank(a) ||
    b.relevanceScore - a.relevanceScore ||
    developmentStamp(b) - developmentStamp(a)
  );
}

function isConfirmedDevelopment(development: DevelopmentRow): boolean {
  return development.verification.status === 'verified' || development.status === 'promoted';
}

function DevelopmentFeed({
  items,
  streamById,
  onReset,
  recoveries,
  onRelax,
}: {
  items: DevelopmentRow[];
  streamById: Record<string, DevelopmentStream>;
  onReset?: () => void;
  recoveries: DevelopmentRecovery[];
  onRelax: (key: DevelopmentRecoveryKey) => void;
}) {
  const grouped = new Map<string, DevelopmentRow[]>();
  for (const development of items) {
    const key = monthKey(development);
    grouped.set(key, [...(grouped.get(key) ?? []), development]);
  }

  if (items.length === 0) {
    return (
      <div
        role="status"
        className="border-b border-[var(--rule-hair)] px-4 py-12 text-center sm:px-5"
      >
        <p className="text-sm font-medium">No matching developments</p>
        <p className="mt-1 text-compact text-muted-foreground">
          Try a broader search or jurisdiction.
        </p>
        {recoveries.length > 0 ? (
          <div
            role="group"
            aria-label="Recover developments by removing a filter"
            className="mt-4 flex flex-wrap items-center justify-center gap-2"
          >
            {recoveries.map((recovery) => (
              <button
                key={recovery.key}
                type="button"
                onClick={() => onRelax(recovery.key)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary/35 bg-secondary px-3 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary pointer-coarse:min-h-11"
              >
                {recovery.label}{' '}
                <span className="text-muted-foreground tabular-nums">
                  ({recovery.count} {recovery.count === 1 ? 'development' : 'developments'})
                </span>
              </button>
            ))}
          </div>
        ) : null}
        {onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="mt-4 h-8 rounded-md border border-border bg-card px-3 text-compact font-medium text-primary transition-colors hover:bg-[var(--row-hover)] pointer-coarse:h-11"
          >
            Clear search and filters
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      {Array.from(grouped.entries()).map(([month, developments]) => (
        <section key={month}>
          <h2 className="flex h-9 items-center border-b border-[var(--rule-hair)] bg-muted/40 px-4 text-compact font-medium text-foreground sm:px-5">
            {month}
          </h2>
          <div>
            {developments.map((development) => {
              const confirmed = isConfirmedDevelopment(development);
              const stream = streamById[development.id] ?? 'government';
              return (
                <ListRow
                  key={development.id}
                  id={development.id}
                  marker={
                    <RowDot
                      label={confirmed ? 'Confirmed' : 'Collector radar lead'}
                      className={confirmed ? DOT_TONES.settled : DOT_TONES.pending}
                    />
                  }
                  title={development.title}
                  action={{ kind: 'external', href: development.url }}
                  review={confirmed ? reviewLabel(development.verification.status) : 'Awaiting review'}
                  summary={
                    <>
                      {development.sourceName}
                      {development.summary ? (
                        <span className="ml-3">{development.summary}</span>
                      ) : null}
                    </>
                  }
                  links={
                    development.relatedPolicyId ? <RegisterLink policyId={development.relatedPolicyId} /> : null
                  }
                  kind={getDevelopmentStreamName(stream)}
                  place={getJurisdictionName(development.jurisdiction)}
                  date={{
                    label: developmentDate(development),
                    dateTime: developmentDateTime(development),
                  }}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function DevelopmentsBrowser({
  developments,
  streamById,
}: DevelopmentsBrowserProps) {
  const defaultView: DevelopmentView = developments.some(isConfirmedDevelopment)
    ? 'confirmed'
    : 'radar';
  const urlState = useSyncExternalStore(
    subscribeDevelopmentsState,
    developmentsStateSnapshot,
    serverDevelopmentsStateSnapshot,
  );
  const filters = useMemo(() => {
    const parsed = parseDevelopmentsFilters(
      new URLSearchParams(splitState(urlState).query),
      defaultView,
    );
    const hashId = decodeHashId(urlState);
    if (hashId && developments.some((item) => item.id === hashId)) {
      const target = developments.find((item) => item.id === hashId)!;
      const revealed: DevelopmentsFilters = {
        ...DEFAULT_DEVELOPMENTS_FILTERS,
        view: isConfirmedDevelopment(target) ? 'confirmed' : 'radar',
      };
      return revealed;
    }
    return parsed;
  }, [urlState, defaultView, developments]);
  const search = filters.search;
  const jurisdiction = filters.jurisdiction;
  const stream = filters.stream;
  const activeTab = filters.view;
  const deferredSearch = useDeferredValue(search.trim().toLowerCase());

  const pendingAnchor = useRef<string | null>(null);
  const [revealCount, setRevealCount] = useState(0);

  const applyFilters = useCallback(
    (patch: Partial<DevelopmentsFilters>) =>
      writeDevelopmentsFilters({ ...filters, ...patch }, defaultView),
    [filters, defaultView],
  );

  useEffect(() => {
    const hashId = decodeHashId(urlState);
    if (!hashId || !developments.some((item) => item.id === hashId)) return;
    if (pendingAnchor.current === hashId) return;
    pendingAnchor.current = hashId;
    setRevealCount((count) => count + 1);
  }, [urlState, developments]);

  const confirmed = useMemo(
    () => developments.filter(isConfirmedDevelopment),
    [developments],
  );
  const radar = useMemo(
    () => developments.filter((item) => !isConfirmedDevelopment(item)),
    [developments],
  );
  const activeItems = useMemo(() => {
    const items = activeTab === 'confirmed' ? confirmed : radar;
    if (activeTab !== 'radar') return items;
    return [...items].sort(compareRadarDevelopments);
  }, [activeTab, confirmed, radar]);
  const filtersActive = search.length > 0 || jurisdiction !== 'all' || stream !== 'all';
  const filteredItems = useMemo(
    () =>
      activeItems.filter((item) =>
        developmentMatchesFilters(
          item,
          { search: deferredSearch, jurisdiction, stream },
          streamById,
        ),
      ),
    [activeItems, deferredSearch, jurisdiction, stream, streamById],
  );
  const recoveries = useMemo(
    () =>
      filteredItems.length === 0
        ? suggestDevelopmentsRecoveries(
            activeItems,
            { search, jurisdiction, stream },
            streamById,
          )
        : [],
    [filteredItems.length, activeItems, search, jurisdiction, stream, streamById],
  );

  useEffect(() => {
    const id = pendingAnchor.current;
    if (!id || !filteredItems.some((item) => item.id === id)) return;
    pendingAnchor.current = null;
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }, [revealCount, filteredItems]);

  const clearFilters = () => {
    applyFilters({ search: '', jurisdiction: 'all', stream: 'all' });
    document.getElementById('filter-results')?.focus({ preventScroll: true });
  };

  const relaxFilter = (key: DevelopmentRecoveryKey) => {
    if (key === 'search') applyFilters({ search: '' });
    else if (key === 'jurisdiction') applyFilters({ jurisdiction: 'all' });
    else applyFilters({ stream: 'all' });
    document.getElementById('filter-results')?.focus({ preventScroll: true });
  };

  const baseId = useId();
  const tabItems: Array<TabItem<DevelopmentView>> = [
    { id: 'confirmed', label: 'Confirmed' },
    { id: 'radar', label: 'Collector radar' },
  ];
  const tabClass = (selected: boolean) =>
    cn(
      'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2.5 text-compact font-medium transition-colors pointer-coarse:h-11',
      selected
        ? 'bg-background text-foreground shadow-[0_0_0_1px_var(--border)]'
        : 'text-muted-foreground hover:text-foreground',
    );

  return (
    <div>
      <PageIntro
        title="Policy developments"
        meta={`${developments.length} tracked from official sources`}
        actions={
          <TabList
            baseId={baseId}
            ariaLabel="Development review status"
            items={tabItems}
            activeId={activeTab}
            onSelect={(tab) => applyFilters({ view: tab })}
            className="inline-flex rounded-md border border-border bg-muted/50 p-0.5"
            itemClassName={tabClass}
            renderCount={(item) => (
              <span className="text-xs tabular-nums text-muted-foreground">
                {item.id === 'confirmed' ? confirmed.length : radar.length}
              </span>
            )}
          />
        }
        description={
          <p>
            Editorially confirmed updates are separated from automated collector radar leads.
            See the{' '}
            <Link
              href="/this-week"
              className="text-primary underline underline-offset-4 hover:no-underline"
            >
              weekly briefing
            </Link>
            , or subscribe with the{' '}
            <a
              href="/feed.xml"
              className="text-primary underline underline-offset-4 hover:no-underline"
            >
              developments feed
            </a>{' '}
            or the{' '}
            <a
              href="/api/developments"
              className="text-primary underline underline-offset-4 hover:no-underline"
            >
              JSON API
            </a>
            .
          </p>
        }
      />

      <FilterBar
        label="Find developments"
        shown={filteredItems.length}
        total={activeItems.length}
        noun="developments"
        active={filtersActive}
        onClear={clearFilters}
      >
        <FilterSearch
          label="Search developments"
          placeholder="Search developments"
          value={search}
          onChange={(value) => applyFilters({ search: value })}
        />
        <FilterSelect
          label="Filter by jurisdiction"
          value={jurisdiction}
          onChange={(value) => applyFilters({ jurisdiction: value })}
        >
          <option value="all">All jurisdictions</option>
          {Object.entries(JURISDICTION_NAMES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          label="Filter by stream"
          value={stream}
          onChange={(value) => applyFilters({ stream: value as 'all' | DevelopmentStream })}
        >
          <option value="all">All streams</option>
          {DEVELOPMENT_STREAMS.map((value) => (
            <option key={value} value={value}>
              {getDevelopmentStreamName(value)}
            </option>
          ))}
        </FilterSelect>
      </FilterBar>

      <div id={tabPanelId(baseId, activeTab)} role="tabpanel" aria-labelledby={`${baseId}-tab-${activeTab}`}>
        <p
          className={cn(
            'flex min-h-9 items-center gap-2 border-b border-[var(--rule-hair)] px-4 py-1.5 text-xs leading-5 text-muted-foreground sm:px-5',
            // The page description says this already, one screen up on a phone.
            activeTab === 'confirmed' && 'max-md:hidden',
          )}
        >
          {activeTab === 'confirmed' ? (
            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--trust)]" />
          ) : (
            <CircleAlert aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--caution)]" />
          )}
          {activeTab === 'confirmed'
            ? 'Editorially verified against the linked official source. Collector radar leads move here once an editor approves them into the register or timeline.'
            : 'Detected automatically on official sources and awaiting editorial review. Approved leads move to Confirmed and the register; out-of-scope leads are dismissed. Months newest first; within a month ranked by relevance, then recency.'}
        </p>

        <DevelopmentFeed
          items={filteredItems}
          streamById={streamById}
          onReset={filtersActive ? clearFilters : undefined}
          recoveries={recoveries}
          onRelax={relaxFilter}
        />
      </div>
    </div>
  );
}
