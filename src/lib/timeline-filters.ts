import { parseCalendarDateForDisplay } from '@/lib/format-policy-date';
import type { StatusOnly } from '@/lib/client-records';
import type { TimelineEvent } from '@/types';

export const TIMELINE_FILTER_KEYS = ['year', 'jurisdiction', 'type'] as const;

export type TimelineFilterKey = (typeof TIMELINE_FILTER_KEYS)[number];

export type TimelineFilters = Record<TimelineFilterKey, string>;

export type ClientTimelineEvent = StatusOnly<TimelineEvent>;

const RECOVERY_LABELS: Record<TimelineFilterKey, string> = {
  year: 'Show all years',
  jurisdiction: 'Show all jurisdictions',
  type: 'Show all event types',
};

export interface TimelineRecovery {
  key: TimelineFilterKey;
  label: string;
  count: number;
}

export function timelineEventMatchesFilters(
  event: ClientTimelineEvent,
  filters: TimelineFilters,
): boolean {
  const matchesJurisdiction =
    filters.jurisdiction === 'all' || event.jurisdiction === filters.jurisdiction;
  const matchesType = filters.type === 'all' || event.type === filters.type;
  const matchesYear =
    filters.year === 'all' ||
    parseCalendarDateForDisplay(event.date).getFullYear() === Number(filters.year);
  return matchesJurisdiction && matchesType && matchesYear;
}

export function suggestTimelineRecoveries(
  events: readonly ClientTimelineEvent[],
  filters: TimelineFilters,
): TimelineRecovery[] {
  const activeKeys = TIMELINE_FILTER_KEYS.filter((key) => filters[key] !== 'all');
  if (activeKeys.length < 2) return [];
  const candidates: TimelineRecovery[] = [];
  for (const key of activeKeys) {
    const relaxed = { ...filters };
    relaxed[key] = 'all';
    const count = events.filter((event) => timelineEventMatchesFilters(event, relaxed)).length;
    if (count > 0) {
      candidates.push({ key, label: RECOVERY_LABELS[key], count });
    }
  }
  return candidates.sort(
    (a, b) =>
      b.count - a.count ||
      TIMELINE_FILTER_KEYS.indexOf(a.key) - TIMELINE_FILTER_KEYS.indexOf(b.key),
  );
}