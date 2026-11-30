'use client';

import { useState, useMemo } from 'react';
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
import type { StatusOnly } from '@/lib/client-records';
import type { RegisterPolicy } from '@/lib/policy-register';

type ClientTimelineEvent = StatusOnly<TimelineEvent>;
import { MetricStrip, PageIntro } from '@/components/layout';
import { cn } from '@/lib/utils';
import { FilterBar, FilterSelect } from '@/components/filter-bar';

export function TimelineBrowser({
  timelineData,
  policiesData,
}: {
  timelineData: ClientTimelineEvent[];
  policiesData: RegisterPolicy[];
}) {
  const [jurisdictionFilter, setJurisdictionFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [selectedEvent, setSelectedEvent] = useState<ClientTimelineEvent | null>(null);

  const filteredEvents = useMemo(() => {
    return timelineData.filter((event) => {
      const matchesJurisdiction =
        jurisdictionFilter === 'all' || event.jurisdiction === jurisdictionFilter;
      const matchesType = typeFilter === 'all' || event.type === typeFilter;
      return matchesJurisdiction && matchesType;
    });
  }, [jurisdictionFilter, typeFilter, timelineData]);

  // Get related policy details
  const relatedPolicy = selectedEvent?.relatedPolicyId
    ? policiesData.find((p) => p.id === selectedEvent.relatedPolicyId)
    : null;

  // Calculate stats
  const stats = useMemo(() => {
    const years = new Set(
      timelineData.map((event) =>
        parseCalendarDateForDisplay(event.date).getFullYear(),
      ),
    );
    const jurisdictions = new Set(timelineData.map((e) => e.jurisdiction));
    return {
      totalEvents: timelineData.length,
      years: years.size,
      jurisdictions: jurisdictions.size,
      verifiedEvents: timelineData.filter(
        (event) => event.verification.status === 'verified',
      ).length,
    };
  }, [timelineData]);

  const hasActiveFilters = jurisdictionFilter !== 'all' || typeFilter !== 'all';
  const clearFilters = () => {
    setJurisdictionFilter('all');
    setTypeFilter('all');
  };

  return (
    <div className="container mx-auto px-4 py-7 sm:px-6 lg:px-8">
      <PageIntro
        title="Policy timeline"
        eyebrow="Register · timeline"
        description="Dated events from the register, each linked to the source that recorded it."
      />

      <MetricStrip metrics={[
        { value: stats.totalEvents, label: 'events' },
        { value: stats.years, label: 'years covered' },
        { value: stats.jurisdictions, label: 'jurisdictions' },
        { value: stats.verifiedEvents, label: 'verified events' },
      ]} />

      <div className="mt-6 min-w-0">
          <FilterBar
            label="Filter timeline events"
            shown={filteredEvents.length}
            total={timelineData.length}
            noun="events"
            active={hasActiveFilters}
            onClear={clearFilters}
          >
            <FilterSelect label="Filter by jurisdiction" value={jurisdictionFilter} onChange={setJurisdictionFilter}>
              <option value="all">All jurisdictions</option>
              {Object.entries(JURISDICTION_NAMES).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </FilterSelect>
            <FilterSelect label="Filter by event type" value={typeFilter} onChange={setTypeFilter}>
              <option value="all">All event types</option>
              {POLICY_LIFECYCLE_TIMELINE_EVENT_TYPES.map((type) => (
                <option key={type} value={type}>{EVENT_TYPE_CONFIG[type].label}</option>
              ))}
            </FilterSelect>
          </FilterBar>

          <ul aria-label="Event types" className="my-4 flex flex-wrap gap-x-5 gap-y-2 border-b border-[var(--rule-hair)] pb-3.5">
            {POLICY_LIFECYCLE_TIMELINE_EVENT_TYPES.map((type) => (
              <li key={type} className="flex items-center gap-2 label text-muted-foreground">
                <span aria-hidden="true" className={cn('inline-flex h-2 w-2 shrink-0 rounded-full', EVENT_TYPE_CONFIG[type].dot)} />
                {EVENT_TYPE_CONFIG[type].label}
              </li>
            ))}
          </ul>

          <Timeline
            events={filteredEvents}
            onEventClick={(event) => setSelectedEvent(event)}
          />
      </div>

      <Dialog open={!!selectedEvent} onOpenChange={() => setSelectedEvent(null)}>
        <DialogContent className="max-w-lg border-t-2 border-t-primary">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-normal leading-snug">{selectedEvent?.title}</DialogTitle>
            <DialogDescription className="flex items-center gap-2 label">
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
                <span className={cn('inline-flex rounded-[var(--radius-control)] px-2 py-0.5 label', EVENT_TYPE_CONFIG[selectedEvent.type].tone)}>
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
              <div className="rounded-[var(--radius-control)] border border-[var(--rule-hair)] border-t-2 border-t-primary bg-muted/40 p-4">
                <p className="label-caps text-muted-foreground">Related policy</p>
                <h4 className="mt-1.5 font-display text-base font-normal text-foreground">{relatedPolicy.title}</h4>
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
