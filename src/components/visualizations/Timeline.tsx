'use client';

import { useMemo } from 'react';
import {
  formatPolicyDate,
  parseCalendarDateForDisplay,
} from '@/lib/format-policy-date';
import { ListRow, RowDot, SourceLink, reviewLabel } from '@/components/list-row';
import { precisionDateTime } from '@/lib/this-week';
import { getJurisdictionName, type Jurisdiction, type TimelineEvent as FullTimelineEvent, type TimelineEventType } from '@/types';
import type { StatusOnly } from '@/lib/client-records';
import type { TimelineFilterKey, TimelineRecovery } from '@/lib/timeline-filters';


type TimelineEvent = StatusOnly<FullTimelineEvent>;

interface TimelineProps {
  events: TimelineEvent[];
  selectedJurisdiction?: Jurisdiction | null;
  onEventClick?: (event: TimelineEvent) => void;
  relaxations?: TimelineRecovery[];
  onRelax?: (key: TimelineFilterKey) => void;
}

export const EVENT_TYPE_CONFIG: Record<TimelineEventType, { label: string; tone: string; dot: string }> = {
  policy_introduced: { label: 'Introduced', tone: 'bg-[var(--status-active-bg)] text-[var(--status-active)]', dot: 'bg-[var(--status-active)]' },
  policy_amended: { label: 'Amended', tone: 'bg-[var(--status-amended-bg)] text-[var(--status-amended)]', dot: 'bg-[var(--status-amended)]' },
  policy_repealed: { label: 'Repealed', tone: 'bg-[var(--status-repealed-bg)] text-[var(--status-repealed)]', dot: 'bg-[var(--status-repealed)]' },
  policy_superseded: { label: 'Superseded', tone: 'bg-[var(--status-repealed-bg)] text-[var(--status-repealed)]', dot: 'bg-[var(--status-repealed)]' },
  announcement: { label: 'Announcement', tone: 'bg-[var(--status-proposed-bg)] text-[var(--status-proposed)]', dot: 'bg-[var(--status-proposed)]' },
  milestone: { label: 'Milestone', tone: 'bg-accent text-primary', dot: 'border-2 border-primary' },
};

export function Timeline({
  events,
  selectedJurisdiction,
  onEventClick,
  relaxations = [],
  onRelax,
}: TimelineProps) {
  const eventsByYear = useMemo(() => {
    const filtered = selectedJurisdiction
      ? events.filter((e) => e.jurisdiction === selectedJurisdiction)
      : events;

    const sorted = [...filtered].sort(
      (a, b) =>
        parseCalendarDateForDisplay(b.date).getTime() -
        parseCalendarDateForDisplay(a.date).getTime(),
    );

    const grouped = new Map<string, TimelineEvent[]>();
    for (const event of sorted) {
      const year = parseCalendarDateForDisplay(event.date).getFullYear().toString();
      grouped.set(year, [...(grouped.get(year) ?? []), event]);
    }
    return grouped;
  }, [events, selectedJurisdiction]);

  const years = Array.from(eventsByYear.keys()).sort((a, b) => Number(b) - Number(a));

  if (years.length === 0) {
    return (
      <div className="border-b border-[var(--rule-hair)] px-4 py-12 text-center sm:px-5">
        <p className="text-sm font-medium">No matching events</p>
        <p className="mt-1 text-[0.8125rem] text-muted-foreground">Try a broader search or jurisdiction.</p>
        {relaxations.length > 0 && onRelax ? (
          <div
            role="group"
            aria-label="Recover events by removing a filter"
            className="mt-4 flex flex-wrap items-center justify-center gap-2"
          >
            {relaxations.map(({ key, label, count }) => (
              <button
                key={key}
                type="button"
                onClick={() => onRelax(key)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary/35 bg-secondary px-3 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary pointer-coarse:min-h-11"
              >
                {label}{' '}
                <span className="text-muted-foreground tabular-nums">
                  ({count} {count === 1 ? 'event' : 'events'})
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      {years.map((year) => (
        <section key={year}>
          <h2 className="flex h-9 items-center gap-2 border-b border-[var(--rule-hair)] bg-muted/40 px-4 text-[0.8125rem] font-medium text-foreground sm:px-5">
            {year}
            <span className="font-normal tabular-nums text-muted-foreground">{eventsByYear.get(year)!.length}</span>
          </h2>
          <div>
            {eventsByYear.get(year)!.map((event) => {
              const config = EVENT_TYPE_CONFIG[event.type];
              return (
                <ListRow
                  key={event.id}
                  marker={<RowDot label={config.label} className={config.dot} />}
                  title={event.title}
                  action={{ kind: 'button', onClick: () => onEventClick?.(event) }}
                  review={reviewLabel(event.verification.status)}
                  summary={event.description}
                  links={
                    event.sourceUrl ? <SourceLink href={event.sourceUrl} /> : null
                  }
                  kind={config.label}
                  place={getJurisdictionName(event.jurisdiction)}
                  date={{
                    label: formatPolicyDate(
                      { type: 'published', date: event.date, precision: event.datePrecision ?? 'day' },
                      { short: true },
                    ),
                    dateTime: precisionDateTime(event.date, event.datePrecision ?? 'day'),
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
