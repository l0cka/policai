'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { PageIntro } from '@/components/layout';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
} from 'lucide-react';
import { formatPolicyDate } from '@/lib/format-policy-date';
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
import { FilterBar, FilterSearch, FilterSelect } from '@/components/filter-bar';

interface DevelopmentsBrowserProps {
  developments: DevelopmentRow[];
  /** Reader stream per development id, derived on the server. */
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

function developmentStamp(development: DevelopmentRow): number {
  return new Date(development.publishedAt || development.detectedAt).getTime();
}

/** YYYYMM in Australia/Sydney so month order matches monthKey grouping. */
function sydneyMonthRank(development: DevelopmentRow): number {
  const month = sydneyCalendarDate(new Date(development.publishedAt || development.detectedAt)).slice(0, 7);
  return Number(month.replace('-', ''));
}

function monthKey(development: DevelopmentRow): string {
  return auDate(new Date(development.publishedAt || development.detectedAt), { month: 'long', year: 'numeric', timeZone: 'Australia/Sydney' });
}

/**
 * Radar list order: months newest-first (Sydney calendar month), then higher
 * relevance within the month, then recency. Global relevance-first would let an
 * older high-score month float above a newer one via Map insertion order.
 */
function compareRadarDevelopments(a: DevelopmentRow, b: DevelopmentRow): number {
  return (
    sydneyMonthRank(b) - sydneyMonthRank(a) ||
    b.relevanceScore - a.relevanceScore ||
    developmentStamp(b) - developmentStamp(a)
  );
}

function eventType(development: DevelopmentRow): string {
  const title = development.title.toLowerCase();
  if (title.includes('consult')) return 'Consultation';
  if (title.includes('release') || title.includes('publish')) return 'New';
  if (title.includes('update') || title.includes('amend')) return 'Update';
  return development.classification === 'heuristic' ? 'Radar' : 'Development';
}

function DevelopmentFeed({
  items,
  onReset,
}: {
  items: DevelopmentRow[];
  onReset?: () => void;
}) {
  const grouped = new Map<string, DevelopmentRow[]>();
  for (const development of items) {
    const key = monthKey(development);
    grouped.set(key, [...(grouped.get(key) ?? []), development]);
  }

  if (items.length === 0) {
    return (
      <div role="status" className="border-b border-[var(--rule-hair)] px-4 py-12 text-center sm:px-5">
        <p className="text-sm font-medium">No matching developments</p>
        <p className="mt-1 text-[0.8125rem] text-muted-foreground">Try a broader search or jurisdiction.</p>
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
              const label = eventType(development);
              return (
                <article
                  key={development.id}
                  id={development.id}
                  className="grid min-h-11 scroll-mt-20 grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-[var(--rule-hair)] px-4 py-2 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 lg:grid-cols-[0.625rem_minmax(0,1fr)_auto_7rem_6rem]"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-2.5 w-2.5 rounded-full border-2',
                      verified ? 'border-[var(--trust)] bg-[var(--trust)]' : 'border-dashed border-[var(--caution)]',
                    )}
                  />
                  <div className="min-w-0">
                    <a
                      href={development.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex max-w-full items-start gap-1 text-[0.8125rem] font-medium leading-5 text-foreground transition-colors hover:text-primary"
                    >
                      <span className="lg:truncate">{development.title}</span>
                      <ArrowUpRight aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
                    </a>
                    <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs leading-5 text-muted-foreground xl:flex-nowrap xl:whitespace-nowrap">
                      <span className={cn('inline-flex shrink-0 items-center gap-1', verified ? 'text-[var(--trust)]' : 'text-[var(--caution)]')}>
                        {verified ? <CheckCircle2 aria-hidden="true" className="h-3 w-3" /> : <CircleAlert aria-hidden="true" className="h-3 w-3" />}
                        {verified ? 'Verified' : 'Needs review'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="lg:hidden">{getJurisdictionName(development.jurisdiction)}</span>
                      <span aria-hidden="true" className="lg:hidden">·</span>
                      <span className="xl:shrink-0">{development.sourceName}</span>
                      {development.relatedPolicyId ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <Link href={`/policies/${development.relatedPolicyId}`} className="inline-flex shrink-0 items-center gap-0.5 font-medium text-primary underline-offset-4 hover:underline">
                            In the register <ArrowRight aria-hidden="true" className="h-3 w-3" />
                          </Link>
                        </>
                      ) : null}
                      {development.summary ? (
                        <>
                          <span aria-hidden="true" className="hidden xl:inline">·</span>
                          <span className="line-clamp-2 basis-full whitespace-normal lg:line-clamp-1 xl:block xl:min-w-0 xl:flex-1 xl:basis-auto xl:truncate">
                            {development.summary}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'col-start-2 row-start-2 inline-flex h-[22px] w-fit items-center rounded-full border px-2 text-xs lg:col-start-auto lg:row-start-auto',
                      label === 'Consultation' || !verified
                        ? 'border-[var(--caution)]/30 text-[var(--status-proposed)]'
                        : 'border-border text-muted-foreground',
                    )}
                  >
                    {label}
                  </span>
                  <span className="hidden truncate text-xs text-muted-foreground lg:block">{getJurisdictionName(development.jurisdiction)}</span>
                  <time className="col-start-3 row-start-1 self-start pt-0.5 text-right text-xs tabular-nums text-muted-foreground lg:col-start-auto lg:row-start-auto lg:self-center lg:pt-0">
                    {developmentDate(development)}
                  </time>
                </article>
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
  const [activeTab, setActiveTab] = useState<'verified' | 'radar'>(() =>
    developments.some((item) => item.verification.status === 'verified')
      ? 'verified'
      : 'radar',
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
      return;
    }
    const target = developments.find((item) => item.id === id);
    if (!target) return;
    setActiveTab(target.verification.status === 'verified' ? 'verified' : 'radar');
    setSearch('');
    setJurisdiction('all');
    setStream('all');
    pendingAnchor.current = id;
    setRevealCount((count) => count + 1);
  }, [developments]);

  useEffect(() => {
    const frame = requestAnimationFrame(revealHash);
    window.addEventListener('hashchange', revealHash);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', revealHash);
    };
  }, [revealHash]);

  const verified = developments.filter((item) => item.verification.status === 'verified');
  const radar = developments.filter((item) => item.verification.status !== 'verified');
  const activeItems = useMemo(() => {
    const items = activeTab === 'verified' ? verified : radar;
    if (activeTab !== 'radar') return items;
    return [...items].sort(compareRadarDevelopments);
  }, [activeTab, verified, radar]);
  const filtersActive = search.length > 0 || jurisdiction !== 'all' || stream !== 'all';
  const filteredItems = useMemo(
    () =>
      activeItems.filter((item) => {
        const matchesSearch = deferredSearch.length === 0 || item.title.toLowerCase().includes(deferredSearch) || item.summary?.toLowerCase().includes(deferredSearch) || item.sourceName.toLowerCase().includes(deferredSearch);
        const matchesJurisdiction = jurisdiction === 'all' || item.jurisdiction === jurisdiction;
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
      selected ? 'bg-background text-foreground shadow-[0_0_0_1px_var(--border)]' : 'text-muted-foreground hover:text-foreground',
    );

  return (
    <div>
      <PageIntro
        title="Policy developments"
        meta={`${developments.length} found on official sources`}
        actions={
          <div className="inline-flex rounded-md border border-border bg-muted/50 p-0.5" role="tablist" aria-label="Development verification state">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'verified'}
              onClick={() => setActiveTab('verified')}
              className={tabClass(activeTab === 'verified')}
            >
              Verified
              <span className="text-xs tabular-nums text-muted-foreground">{verified.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'radar'}
              onClick={() => setActiveTab('radar')}
              className={tabClass(activeTab === 'radar')}
            >
              Unconfirmed
              <span className="text-xs tabular-nums text-muted-foreground">{radar.length}</span>
            </button>
          </div>
        }
        description={
          <p>
            Records an editor has checked are listed separately from leads that are still unconfirmed. Subscribe with the{' '}
            <a href="/feed.xml" className="text-primary underline underline-offset-4 hover:no-underline">
              developments feed
            </a>
            {' '}
            or the{' '}
            <a href="/api/developments" className="text-primary underline underline-offset-4 hover:no-underline">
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
        <FilterSearch label="Search developments" placeholder="Search developments" value={search} onChange={setSearch} />
        <FilterSelect label="Filter by jurisdiction" value={jurisdiction} onChange={setJurisdiction}>
          <option value="all">All jurisdictions</option>
          {Object.entries(JURISDICTION_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </FilterSelect>
        <FilterSelect label="Filter by stream" value={stream} onChange={(value) => setStream(value as 'all' | DevelopmentStream)}>
          <option value="all">All streams</option>
          {DEVELOPMENT_STREAMS.map((value) => <option key={value} value={value}>{getDevelopmentStreamName(value)}</option>)}
        </FilterSelect>
      </FilterBar>

      <p className="flex min-h-9 items-center gap-2 border-b border-[var(--rule-hair)] px-4 py-1.5 text-xs text-muted-foreground sm:px-5">
        {activeTab === 'verified' ? <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--trust)]" /> : <CircleAlert aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--caution)]" />}
        {activeTab === 'verified' ? 'Checked against the linked official source.' : 'Detected automatically and not yet editorially verified. Months newest first; within a month ranked by relevance, then recency.'}
      </p>

      <DevelopmentFeed
        items={filteredItems}
        onReset={filtersActive ? clearFilters : undefined}
      />
    </div>
  );
}
