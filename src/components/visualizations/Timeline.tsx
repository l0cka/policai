'use client';

import { useMemo } from 'react';
import {
  formatPolicyDate,
  parseCalendarDateForDisplay,
} from '@/lib/format-policy-date';
import { ListRow, RowDot, reviewLabel } from '@/components/list-row';
import { precisionDateTime } from '@/lib/this-week';
import { getJurisdictionName, type Jurisdiction, type TimelineEvent as FullTimelineEvent, type TimelineEventType } from '@/types';
import type { StatusOnly } from '@/lib/client-records';

import { ArrowUpRight } from 'lucide-react';

type TimelineEvent = StatusOnly<FullTimelineEvent>;

interface TimelineProps {
  events: TimelineEvent[];
  selectedJurisdiction?: Jurisdiction | null;
  onEventClick?: (event: TimelineEvent) => void;
}

export const EVENT_TYPE_CONFIG: Record<TimelineEventType, { label: string; tone: string; dot: string }> = {
  policy_introduced: { label: 'Introduced', tone: 'bg-[var(--status-active-bg)] text-[var(--status-active)]', dot: 'bg-[var(--status-active)]' },
  policy_amended: { label: 'Amended', tone: 'bg-[var(--status-amended-bg)] text-[var(--status-amended)]', dot: 'bg-[var(--status-amended)]' },
  policy_repealed: { label: 'Repealed', tone: 'bg-[var(--status-repealed-bg)] text-[var(--status-repealed)]', dot: 'bg-[var(--status-repealed)]' },
  policy_superseded: { label: 'Superseded', tone: 'bg-[var(--status-repealed-bg)] text-[var(--status-repealed)]', dot: 'bg-[var(--status-repealed)]' },
  announcement: { label: 'Announcement', tone: 'bg-[var(--status-proposed-bg)] text-[var(--status-proposed)]', dot: 'bg-[var(--status-proposed)]' },
  milestone: { label: 'Milestone', tone: 'bg-accent text-primary', dot: 'border-2 border-primary' },
};

export function Timeline({ events, selectedJurisdiction, onEventClick }: TimelineProps) {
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
                    event.sourceUrl ? (
                      <a
                        href={event.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-medium text-primary underline-offset-4 hover:underline"
                      >
                        Source
                        <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                      </a>
                    ) : null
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
