'use client';

import { useState, useMemo, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight, Calendar } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { StatusPill, SourceState } from '@/components/policy-indicators';
import { Timeline, EVENT_TYPE_CONFIG } from '@/components/visualizations/Timeline';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { parseCalendarDateForDisplay } from '@/lib/format-policy-date';
import {
  JURISDICTION_NAMES,
  POLICY_LIFECYCLE_TIMELINE_EVENT_TYPES,
  getPolicyTypeName,
  type TimelineEvent,
} from '@/types';
import type { RegisterPolicy } from '@/lib/policy-register';
import {
  TIMELINE_FILTER_KEYS,
  suggestTimelineRecoveries,
  timelineEventMatchesFilters,
  type ClientTimelineEvent,
  type TimelineFilterKey,
  type TimelineFilters,
} from '@/lib/timeline-filters';
import { MetricStrip, PageIntro } from '@/components/layout';
import { cn } from '@/lib/utils';
import { FilterBar, FilterSelect } from '@/components/filter-bar';

const TIMELINE_STATE_EVENT = 'timeline-state';

const ALL_TIMELINE_FILTERS: TimelineFilters = { year: 'all', jurisdiction: 'all', type: 'all' };

function parseTimelineFilters(
  params: URLSearchParams,
  years: ReadonlySet<number>,
): TimelineFilters {
  const year = params.get('year') ?? '';
  const jurisdiction = params.get('jurisdiction') ?? '';
  const type = params.get('type') ?? '';
  return {
    year: /^\d{4}$/.test(year) && years.has(Number(year)) ? year : 'all',
    jurisdiction: Object.hasOwn(JURISDICTION_NAMES, jurisdiction) ? jurisdiction : 'all',
    type: POLICY_LIFECYCLE_TIMELINE_EVENT_TYPES.some((value) => value === type) ? type : 'all',
  };
}

function writeTimelineFilters(filters: TimelineFilters) {
  const url = new URL(window.location.href);
  for (const key of TIMELINE_FILTER_KEYS) {
    const value = filters[key];
    if (value === 'all') url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  window.history.replaceState(window.history.state, '', url);
  window.dispatchEvent(new Event(TIMELINE_STATE_EVENT));
}

function subscribeTimelineState(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener(TIMELINE_STATE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(TIMELINE_STATE_EVENT, onChange);
  };
}

const timelineStateSnapshot = () => window.location.search;
const serverTimelineStateSnapshot = () => '';

export function TimelineBrowser({
  timelineData,
  policiesData,
}: {
  timelineData: ClientTimelineEvent[];
  policiesData: RegisterPolicy[];
}) {
  const [selectedEvent, setSelectedEvent] = useState<ClientTimelineEvent | null>(null);
  const query = useSyncExternalStore(
    subscribeTimelineState,
    timelineStateSnapshot,
    serverTimelineStateSnapshot,
  );

  const years = useMemo(
    () =>
      new Set(
        timelineData.map((event) =>
          parseCalendarDateForDisplay(event.date).getFullYear(),
        ),
      ),
    [timelineData],
  );
  const yearOptions = useMemo(() => [...years].sort((a, b) => b - a), [years]);
  const filters = useMemo(
    () => parseTimelineFilters(new URLSearchParams(query), years),
    [query, years],
  );
  const updateFilters = (patch: Partial<TimelineFilters>) =>
    writeTimelineFilters({ ...filters, ...patch });
  const clearFilters = () => {
    writeTimelineFilters(ALL_TIMELINE_FILTERS);
    document.getElementById('filter-results')?.focus({ preventScroll: true });
  };

  const legendTypes = useMemo(
    () =>
      (Object.keys(EVENT_TYPE_CONFIG) as TimelineEvent['type'][]).filter((type) =>
        timelineData.some((event) => event.type === type),
      ),
    [timelineData],
  );
  const filteredEvents = useMemo(
    () => timelineData.filter((event) => timelineEventMatchesFilters(event, filters)),
    [filters, timelineData],
  );
  const relaxations = useMemo(
    () =>
      filteredEvents.length === 0
        ? suggestTimelineRecoveries(timelineData, filters)
        : [],
    [filteredEvents.length, timelineData, filters],
  );

  const relaxFilter = (key: TimelineFilterKey) => {
    const relaxed = { ...filters };
    relaxed[key] = 'all';
    writeTimelineFilters(relaxed);
    document.getElementById('filter-results')?.focus({ preventScroll: true });
  };

  const relatedPolicy = selectedEvent?.relatedPolicyId
    ? policiesData.find((p) => p.id === selectedEvent.relatedPolicyId)
    : null;

  const stats = useMemo(() => {
    const jurisdictions = new Set(timelineData.map((e) => e.jurisdiction));
    return {
      totalEvents: timelineData.length,
      years: years.size,
      jurisdictions: jurisdictions.size,
      verifiedEvents: timelineData.filter(
        (event) => event.verification.status === 'verified',
      ).length,
    };
  }, [years, timelineData]);

  const hasActiveFilters =
    filters.year !== 'all' || filters.jurisdiction !== 'all' || filters.type !== 'all';

  return (
    <div>
      <PageIntro
        title="Policy timeline"
        meta={<MetricStrip metrics={[
          { value: stats.totalEvents, label: 'events' },
          { value: stats.years, label: 'years covered' },
          { value: stats.jurisdictions, label: 'jurisdictions' },
          { value: stats.verifiedEvents, label: 'verified events' },
        ]} />}
        description="Dated events from the register, each linked to the source that recorded it."
      />

      <FilterBar
        label="Filter timeline events"
        shown={filteredEvents.length}
        total={timelineData.length}
        noun="events"
        active={hasActiveFilters}
        onClear={clearFilters}
      >
        <FilterSelect label="Filter by year" value={filters.year} onChange={(year) => updateFilters({ year })}>
          <option value="all">All years</option>
          {yearOptions.map((year) => (
            <option key={year} value={year}>{year}</option>
          ))}
        </FilterSelect>
        <FilterSelect label="Filter by jurisdiction" value={filters.jurisdiction} onChange={(jurisdiction) => updateFilters({ jurisdiction })}>
          <option value="all">All jurisdictions</option>
          {Object.entries(JURISDICTION_NAMES).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </FilterSelect>
        <FilterSelect label="Filter by event type" value={filters.type} onChange={(type) => updateFilters({ type })}>
          <option value="all">All event types</option>
          {POLICY_LIFECYCLE_TIMELINE_EVENT_TYPES.map((type) => (
            <option key={type} value={type}>{EVENT_TYPE_CONFIG[type].label}</option>
          ))}
        </FilterSelect>
        <ul aria-label="Event types" className="flex w-full flex-wrap gap-x-4 gap-y-1 lg:w-auto">
          {legendTypes.map((type) => (
            <li key={type} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span aria-hidden="true" className={cn('inline-flex h-2 w-2 shrink-0 rounded-full', EVENT_TYPE_CONFIG[type].dot)} />
              {EVENT_TYPE_CONFIG[type].label}
            </li>
          ))}
        </ul>
      </FilterBar>

      <Timeline
        events={filteredEvents}
        relaxations={relaxations}
        onRelax={relaxFilter}
        onEventClick={(event) => setSelectedEvent(event)}
      />

      <Dialog open={!!selectedEvent} onOpenChange={() => setSelectedEvent(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold leading-snug tracking-[-0.01em]">{selectedEvent?.title}</DialogTitle>
            <DialogDescription className="flex items-center gap-2 text-xs">
              <Calendar className="h-3.5 w-3.5" />
              {selectedEvent &&
                formatPolicyDate({
                  type: 'published',
                  date: selectedEvent.date,
                  precision: selectedEvent.datePrecision ?? 'day',
                })}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              {selectedEvent ? (
                <span className={cn('inline-flex h-[22px] items-center rounded-full px-2 text-xs', EVENT_TYPE_CONFIG[selectedEvent.type].tone)}>
                  {EVENT_TYPE_CONFIG[selectedEvent.type].label}
                </span>
              ) : null}
              <span className="text-xs text-muted-foreground">
                {selectedEvent ? JURISDICTION_NAMES[selectedEvent.jurisdiction] : null}
              </span>
              {selectedEvent ? <SourceState verification={selectedEvent.verification} /> : null}
            </div>

            <p className="text-sm leading-6 text-muted-foreground">{selectedEvent?.description}</p>

            {relatedPolicy && (
              <div className="rounded-md border border-[var(--rule-hair)] bg-muted/40 p-3.5">
                <p className="text-xs text-muted-foreground">Related policy</p>
                <h4 className="mt-1 text-sm font-semibold text-foreground">{relatedPolicy.title}</h4>
                <p className="mt-1 line-clamp-2 text-sm leading-6 text-muted-foreground">
                  {relatedPolicy.description}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <StatusPill status={relatedPolicy.status} />
                  <span className="text-xs text-muted-foreground">{getPolicyTypeName(relatedPolicy.type)}</span>
                  <Link
                    href={`/policies/${relatedPolicy.id}`}
                    className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
                  >
                    View policy
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}

            {selectedEvent?.sourceUrl && (
              <a
                href={selectedEvent.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                View source
                <ArrowRight className="h-3 w-3" />
              </a>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
