import {
  DEADLINE_DATE_TYPES,
  getUpcomingDateTypeName,
  isDeadlineDateType,
  type CollectionMeta,
  type DatePrecision,
  type Development,
  type Jurisdiction,
  type Policy,
  type PolicyDateType,
  type PolicyStatus,
  type PolicyType,
  type PublishedArticle,
} from '@/types';

import { sydneyCalendarDate } from '@/lib/calendar-date';
import { COMMITTEE_REPORT_DUE, type DatedEntry } from '@/lib/legislation/overview';

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function collectionAnchor(
  meta: Pick<CollectionMeta, 'lastUsableAt' | 'lastCollectedAt'>,
): string | null {
  return meta.lastUsableAt ?? meta.lastCollectedAt;
}

export interface WeekWindow {
  start: number;
  end: number;
}

export function weekWindowEndingAt(
  anchor: string | Date | null | undefined,
): WeekWindow | null {
  if (!anchor) return null;
  const end = new Date(anchor).getTime();
  if (!Number.isFinite(end)) return null;
  return { start: end - WEEK_MS, end };
}

function isWeeklyDevelopment(
  development: Development,
  window: WeekWindow,
): boolean {
  if (development.status === 'dismissed') return false;
  if (development.verification.status !== 'verified') return false;
  const detectedAt = new Date(development.detectedAt).getTime();
  return (
    Number.isFinite(detectedAt) &&
    detectedAt >= window.start &&
    detectedAt <= window.end
  );
}

export function selectWeeklyDevelopments(
  developments: readonly Development[],
  window: WeekWindow,
): Development[] {
  return developments
    .filter((development) => isWeeklyDevelopment(development, window))
    .sort(
      (a, b) =>
        b.relevanceScore - a.relevanceScore ||
        new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime(),
    );
}

export type WeeklyArticle = Pick<
  PublishedArticle,
  'slug' | 'type' | 'title' | 'summary' | 'publishedAt' | 'cites'
>;

export type WeeklyActivityItem =
  | { kind: 'article'; id: string; sortDate: string; article: WeeklyArticle }
  | { kind: 'development'; id: string; sortDate: string; development: Development }
  | { kind: 'legislation'; id: string; sortDate: string; entry: DatedEntry };

const KIND_ORDER: Record<WeeklyActivityItem['kind'], number> = {
  legislation: 0,
  article: 1,
  development: 2,
};

function compareActivityItems(a: WeeklyActivityItem, b: WeeklyActivityItem): number {
  const byDate = b.sortDate.localeCompare(a.sortDate);
  if (byDate !== 0) return byDate;
  const byKind = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  if (byKind !== 0) return byKind;
  if (a.kind === 'development' && b.kind === 'development') {
    const byScore = b.development.relevanceScore - a.development.relevanceScore;
    if (byScore !== 0) return byScore;
  }
  return a.id.localeCompare(b.id);
}

export function selectWeeklyArticles(
  articles: readonly WeeklyArticle[],
  window: WeekWindow,
): WeeklyArticle[] {
  const startDay = sydneyCalendarDate(new Date(window.start));
  const endDay = sydneyCalendarDate(new Date(window.end));
  return articles
    .filter(
      (article) =>
        article.publishedAt >= startDay && article.publishedAt <= endDay,
    )
    .sort(
      (a, b) =>
        b.publishedAt.localeCompare(a.publishedAt) ||
        a.slug.localeCompare(b.slug),
    );
}

export function buildWeeklyActivityStream({
  articles,
  developments,
  stages,
  window,
}: {
  articles: readonly WeeklyArticle[];
  developments: readonly Development[];
  stages: readonly DatedEntry[];
  window: WeekWindow;
}): WeeklyActivityItem[] {
  const items: WeeklyActivityItem[] = [
    ...selectWeeklyArticles(articles, window).map((article) => ({
      kind: 'article' as const,
      id: `article:${article.slug}`,
      sortDate: article.publishedAt,
      article,
    })),
    ...selectWeeklyDevelopments(developments, window).map((development) => ({
      kind: 'development' as const,
      id: `development:${development.id}`,
      sortDate: sydneyCalendarDate(new Date(development.detectedAt)),
      development,
    })),
    ...stages.map((entry) => ({
      kind: 'legislation' as const,
      id: `legislation:${entry.record.id}:${entry.date}:${entry.label}`,
      sortDate: entry.date,
      entry,
    })),
  ];
  return items.sort(compareActivityItems);
}

export function selectRecentActivityFallback({
  articles,
  developments,
  window,
  limit = 5,
}: {
  articles: readonly WeeklyArticle[];
  developments: readonly Development[];
  window: WeekWindow;
  limit?: number;
}): WeeklyActivityItem[] {
  const startDay = sydneyCalendarDate(new Date(window.start));
  const priorArticles: WeeklyActivityItem[] = articles
    .filter((article) => article.publishedAt < startDay)
    .map((article) => ({
      kind: 'article' as const,
      id: `article:${article.slug}`,
      sortDate: article.publishedAt,
      article,
    }));
  const priorDevelopments: WeeklyActivityItem[] = developments
    .filter((development) => {
      if (development.status === 'dismissed') return false;
      if (development.verification.status !== 'verified') return false;
      const detectedAt = new Date(development.detectedAt).getTime();
      return Number.isFinite(detectedAt) && detectedAt < window.start;
    })
    .map((development) => ({
      kind: 'development' as const,
      id: `development:${development.id}`,
      sortDate: sydneyCalendarDate(new Date(development.detectedAt)),
      development,
    }));
  return [...priorArticles, ...priorDevelopments]
    .sort(compareActivityItems)
    .slice(0, limit);
}

const UPCOMING_DATE_TYPES: readonly PolicyDateType[] = [
  'effective',
  'commenced',
  ...DEADLINE_DATE_TYPES,
];

const UPCOMING_POLICY_STATUSES: readonly PolicyStatus[] = ['proposed', 'active', 'amended'];

export interface UpcomingPolicyDate {
  policyId: string;
  policyTitle: string;
  jurisdiction: Jurisdiction;
  type: PolicyType;
  status: PolicyStatus;
  reviewDue: boolean;
  sourceUrl: string;
  dateType: PolicyDateType;
  label: string;
  date: string;
  precision: DatePrecision;
}

function calendarDay(value: Date | string): string | null {
  if (value instanceof Date && !Number.isFinite(value.getTime())) return null;
  const day = value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}

function upcomingDateLabel(policy: Policy, type: PolicyDateType, day: string): string {
  const reportDue =
    type === 'scheduled_review' &&
    policy.legislative?.events.some(
      ({ event }) => event.kind === 'referred' && event.reportDue === day,
    );
  return reportDue ? COMMITTEE_REPORT_DUE : getUpcomingDateTypeName(type);
}

export function selectUpcomingPolicyDates(
  policies: readonly Policy[],
  window: WeekWindow,
): UpcomingPolicyDate[] {
  const upcoming: UpcomingPolicyDate[] = [];
  const today = sydneyCalendarDate(new Date(window.end));
  const seen = new Set<string>();
  for (const policy of policies) {
    if (policy.verification.status !== 'verified' && policy.verification.status !== 'stale') continue;
    if (!UPCOMING_POLICY_STATUSES.includes(policy.status)) continue;
    for (const policyDate of policy.dates) {
      if (!UPCOMING_DATE_TYPES.includes(policyDate.type)) continue;
      const day = calendarDay(policyDate.date);
      if (!day) continue;
      const length = policyDate.precision === 'year' ? 4 : policyDate.precision === 'month' ? 7 : 10;
      if (day.slice(0, length) < today.slice(0, length)) continue;
      const key = `${policy.id}:${policyDate.type}:${day.slice(0, length)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      upcoming.push({
        policyId: policy.id,
        policyTitle: policy.title,
        jurisdiction: policy.jurisdiction,
        type: policy.type,
        status: policy.status,
        reviewDue: policy.verification.status === 'stale',
        sourceUrl: policy.sourceUrl,
        dateType: policyDate.type,
        label: upcomingDateLabel(policy, policyDate.type, day),
        date: day,
        precision: policyDate.precision,
      });
    }
  }
  return upcoming.sort((a, b) => a.date.localeCompare(b.date) || a.policyId.localeCompare(b.policyId));
}

export function splitUpcomingDeadlines(items: readonly UpcomingPolicyDate[]): {
  deadlines: UpcomingPolicyDate[];
  other: UpcomingPolicyDate[];
} {
  const deadlines: UpcomingPolicyDate[] = [];
  const other: UpcomingPolicyDate[] = [];
  for (const item of items) {
    (isDeadlineDateType(item.dateType) ? deadlines : other).push(item);
  }
  return { deadlines, other };
}

export function precisionDateTime(
  date: Date | string,
  precision: DatePrecision,
): string {
  const day = date instanceof Date ? date.toISOString().slice(0, 10) : date.slice(0, 10);
  return day.slice(0, precision === 'year' ? 4 : precision === 'month' ? 7 : 10);
}

export function upcomingDateCountdown(
  item: Pick<UpcomingPolicyDate, 'date' | 'precision'>,
  today: string,
): string | null {
  if (item.precision === 'year') {
    return item.date.slice(0, 4) === today.slice(0, 4) ? 'this year' : null;
  }
  if (item.precision === 'month') {
    return item.date.slice(0, 7) === today.slice(0, 7) ? 'this month' : null;
  }
  const days = Math.round(
    (Date.parse(`${item.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
      (24 * 60 * 60 * 1000),
  );
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

export function isUrgentCountdown(countdown: string | null): boolean {
  if (!countdown) return false;
  if (countdown === 'today' || countdown === 'tomorrow') return true;
  const match = countdown.match(/^in (\d+) days?$/);
  return match !== null && Number(match[1]) <= 14;
}

export interface DeadlinesDueSoon {
  count: number;
  first: UpcomingPolicyDate;
}

export function deadlinesDueSoon(
  deadlines: readonly UpcomingPolicyDate[],
  today: string,
): DeadlinesDueSoon | null {
  const soon = deadlines
    .filter((item) => item.precision === 'day' && isUrgentCountdown(upcomingDateCountdown(item, today)))
    .sort((a, b) => a.date.localeCompare(b.date));
  return soon.length > 0 ? { count: soon.length, first: soon[0] } : null;
}
