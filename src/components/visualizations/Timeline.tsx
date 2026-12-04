'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import {
  formatPolicyDate,
  parseCalendarDateForDisplay,
} from '@/lib/format-policy-date';
import { SourceState } from '@/components/policy-indicators';
import { getJurisdictionName, type Jurisdiction, type TimelineEvent as FullTimelineEvent, type TimelineEventType } from '@/types';
import type { StatusOnly } from '@/lib/client-records';

type TimelineEvent = StatusOnly<FullTimelineEvent>;
import { ArrowUpRight } from 'lucide-react';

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
                <article
                  key={event.id}
                  onClick={() => onEventClick?.(event)}
                  className="group grid min-h-11 cursor-pointer grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-[var(--rule-hair)] px-4 py-2 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 lg:grid-cols-[0.625rem_minmax(0,1fr)_auto_7rem_auto_6rem]"
                >
                  <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-full', config.dot)} />
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEventClick?.(event);
                      }}
                      className="block max-w-full text-left text-[0.8125rem] font-medium leading-5 text-foreground group-hover:text-primary lg:truncate"
                    >
                      {event.title}
                    </button>
                    <p className="line-clamp-2 text-xs leading-5 text-muted-foreground lg:line-clamp-1">{event.description}</p>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs leading-5 text-muted-foreground lg:hidden">
                      <span>{getJurisdictionName(event.jurisdiction)}</span>
                      {event.verification.status === 'verified' ? null : (
                        <SourceState verification={event.verification} />
                      )}
                    </p>
                  </div>
                  <span className="col-start-2 row-start-2 inline-flex h-[22px] w-fit items-center rounded-full border border-border px-2 text-xs text-muted-foreground lg:col-start-auto lg:row-start-auto">
                    {config.label}
                  </span>
                  <span className="hidden min-w-0 truncate text-xs text-muted-foreground lg:block">
                    {getJurisdictionName(event.jurisdiction)}
                  </span>
                  <span className="hidden items-center gap-2 whitespace-nowrap lg:flex">
                    {event.verification.status === 'verified' ? null : (
                      <SourceState verification={event.verification} />
                    )}
                    {event.sourceUrl ? (
                      <a
                        href={event.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-0.5 text-xs text-primary hover:underline"
                      >
                        Source <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                      </a>
                    ) : null}
                  </span>
                  <time className="col-start-3 row-start-1 self-start pt-0.5 text-right text-xs tabular-nums text-muted-foreground lg:col-start-auto lg:row-start-auto lg:self-center lg:pt-0">
                    {formatPolicyDate(
                      { type: 'published', date: event.date, precision: event.datePrecision ?? 'day' },
                      { short: true },
                    )}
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
