'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, CircleAlert } from 'lucide-react';
import { PageIntro } from '@/components/layout';
import { FilterBar, FilterSearch, FilterSelect } from '@/components/filter-bar';
import { UpdateFeedRow } from '@/components/update-feed-row';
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
import { auDate, sydneyShortDate } from '@/lib/au-date';
import { sydneyCalendarDate } from '@/lib/calendar-date';

type DevelopmentView = 'confirmed' | 'radar';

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

function parseViewParam(search: string): DevelopmentView | null {
  const view = new URLSearchParams(search).get('view');
  if (view === 'radar') return 'radar';
  if (view === 'confirmed' || view === 'verified') return 'confirmed';
  return null;
}

function isConfirmedDevelopment(development: DevelopmentRow): boolean {
  return development.verification.status === 'verified' || development.status === 'promoted';
}

function DevelopmentFeed({
  items,
  streamById,
  onReset,
}: {
  items: DevelopmentRow[];
  streamById: Record<string, DevelopmentStream>;
  onReset?: () => void;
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
        <p className="mt-1 text-[0.8125rem] text-muted-foreground">
          Try a broader search or jurisdiction.
        </p>
        {onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="mt-4 h-8 rounded-md border border-border bg-card px-3 text-[0.8125rem] font-medium text-primary transition-colors hover:bg-[var(--row-hover)] pointer-coarse:h-11"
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
          <h2 className="flex h-9 items-center border-b border-[var(--rule-hair)] bg-muted/40 px-4 text-[0.8125rem] font-medium text-foreground sm:px-5">
            {month}
          </h2>
          <div>
            {developments.map((development) => {
              const verified = development.verification.status === 'verified';
              const confirmed = isConfirmedDevelopment(development);
              const stream = streamById[development.id] ?? 'government';
              const streamLabel = getDevelopmentStreamName(stream);
              const jurisdictionLabel = getJurisdictionName(development.jurisdiction);
              return (
                <UpdateFeedRow
                  key={development.id}
                  id={development.id}
                  indicator={confirmed ? { kind: 'verified' } : { kind: 'radar' }}
                  title={development.title}
                  href={development.url}
                  external
                  meta={
                    <>
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1',
                          verified ? 'text-[var(--trust)]' : 'text-[var(--caution)]',
                        )}
                      >
                        {confirmed ? (
                          <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
                        ) : (
                          <CircleAlert aria-hidden="true" className="h-3 w-3" />
                        )}
                        {verified ? 'Confirmed' : confirmed ? 'Confirmed · Review due' : 'Awaiting review'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="lg:hidden">{jurisdictionLabel}</span>
                      <span aria-hidden="true" className="lg:hidden">
                        ·
                      </span>
                      <span className="xl:shrink-0">{development.sourceName}</span>
                      {development.relatedPolicyId ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <Link
                            href={`/policies/${development.relatedPolicyId}`}
                            className="inline-flex shrink-0 items-center gap-0.5 font-medium text-primary underline-offset-4 hover:underline"
                          >
                            In register
                            <ArrowRight aria-hidden="true" className="h-3 w-3" />
                          </Link>
                        </>
                      ) : null}
                    </>
                  }
                  summary={development.summary}
                  badge={streamLabel}
                  badgeTone={stream === 'consultation' || !confirmed ? 'caution' : 'default'}
                  secondaryColumn={jurisdictionLabel}
                  dateLabel={developmentDate(development)}
                  dateTime={developmentDateTime(development)}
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
  const [activeTab, setActiveTab] = useState<DevelopmentView>(() =>
    developments.some(isConfirmedDevelopment) ? 'confirmed' : 'radar',
  );
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search.trim().toLowerCase());
  const [jurisdiction, setJurisdiction] = useState('all');
  const [stream, setStream] = useState<'all' | DevelopmentStream>('all');

  const pendingAnchor = useRef<string | null>(null);
  const [revealCount, setRevealCount] = useState(0);

  const revealHash = useCallback(() => {
    let id: string;
    try {
      id = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return false;
    }
    if (!id) return false;
    const target = developments.find((item) => item.id === id);
    if (!target) return false;
    setActiveTab(isConfirmedDevelopment(target) ? 'confirmed' : 'radar');
    setSearch('');
    setJurisdiction('all');
    setStream('all');
    pendingAnchor.current = id;
    setRevealCount((count) => count + 1);
    return true;
  }, [developments]);

  const syncFromLocation = useCallback(() => {
    if (revealHash()) return;
    const requested = parseViewParam(window.location.search);
    if (requested) setActiveTab(requested);
  }, [revealHash]);

  useEffect(() => {
    const frame = requestAnimationFrame(syncFromLocation);
    window.addEventListener('hashchange', revealHash);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', revealHash);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, [revealHash, syncFromLocation]);

  const selectTab = (tab: DevelopmentView) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    if (tab === 'radar') {
      url.searchParams.set('view', 'radar');
    } else {
      url.searchParams.delete('view');
    }
    url.hash = '';
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  };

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
      activeItems.filter((item) => {
        const matchesSearch =
          deferredSearch.length === 0 ||
          item.title.toLowerCase().includes(deferredSearch) ||
          item.summary?.toLowerCase().includes(deferredSearch) ||
          item.sourceName.toLowerCase().includes(deferredSearch);
        const matchesJurisdiction =
          jurisdiction === 'all' || item.jurisdiction === jurisdiction;
        const matchesStream = stream === 'all' || streamById[item.id] === stream;
        return matchesSearch && matchesJurisdiction && matchesStream;
      }),
    [activeItems, deferredSearch, jurisdiction, stream, streamById],
  );

  useEffect(() => {
    const id = pendingAnchor.current;
    if (!id || !filteredItems.some((item) => item.id === id)) return;
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
    pendingAnchor.current = null;
  }, [revealCount, filteredItems]);

  const clearFilters = () => {
    setSearch('');
    setJurisdiction('all');
    setStream('all');
  };

  const tabClass = (selected: boolean) =>
    cn(
      'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2.5 text-[0.8125rem] font-medium transition-colors pointer-coarse:h-11',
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
          <div
            className="inline-flex rounded-md border border-border bg-muted/50 p-0.5"
            role="tablist"
            aria-label="Development review status"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'confirmed'}
              onClick={() => selectTab('confirmed')}
              className={tabClass(activeTab === 'confirmed')}
            >
              Confirmed
              <span className="text-xs tabular-nums text-muted-foreground">
                {confirmed.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'radar'}
              onClick={() => selectTab('radar')}
              className={tabClass(activeTab === 'radar')}
            >
              Collector radar
              <span className="text-xs tabular-nums text-muted-foreground">
                {radar.length}
              </span>
            </button>
          </div>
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
          onChange={setSearch}
        />
        <FilterSelect
          label="Filter by jurisdiction"
          value={jurisdiction}
          onChange={setJurisdiction}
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
          onChange={(value) => setStream(value as 'all' | DevelopmentStream)}
        >
          <option value="all">All streams</option>
          {DEVELOPMENT_STREAMS.map((value) => (
            <option key={value} value={value}>
              {getDevelopmentStreamName(value)}
            </option>
          ))}
        </FilterSelect>
      </FilterBar>

      <p className="flex min-h-9 items-center gap-2 border-b border-[var(--rule-hair)] px-4 py-1.5 text-xs leading-5 text-muted-foreground sm:px-5">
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
      />
    </div>
  );
}
