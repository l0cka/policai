import { sydneyCalendarDate } from './au-date';
import { getPool } from './db';
import { getUpcomingDeadlines } from './deadline-data';
import { primaryClosingDate } from './deadline-model';
import { getRadarPage, type RadarRow } from './radar-data';
import { WEEKLY_ANCHOR_SQL, WEEKLY_DEVELOPMENTS_SQL } from './weekly-query';
import { withCleanTitles } from './display-title';

export type WeeklySignal = Pick<
  RadarRow,
  | 'id'
  | 'title'
  | 'url'
  | 'blurb'
  | 'excerpt'
  | 'stream'
  | 'opportunity_reason'
  | 'published_at'
  | 'created_at'
  | 'source_name'
  | 'allow_excerpt'
  | 'closing_date'
>;

type RawWeeklySignal = WeeklySignal & { total: number; deadlines?: unknown };

export function splitWeeklyOpportunities(rows: RadarRow[]): {
  closingSoon: RadarRow[];
  ongoing: RadarRow[];
} {
  const closingSoon: RadarRow[] = [];
  const ongoing: RadarRow[] = [];
  for (const row of rows) {
    if (row.closing_date) closingSoon.push(row);
    else ongoing.push(row);
  }
  closingSoon.sort((a, b) => (a.closing_date ?? '').localeCompare(b.closing_date ?? ''));
  return { closingSoon, ongoing };
}

export async function getWeeklyBrief(
  asOf: Date,
  options: { deadlineLimit?: number; signalLimit?: number } = {},
) {
  const deadlineLimit = Math.min(Math.max(1, options.deadlineLimit ?? 5), 25);
  const signalLimit = Math.min(Math.max(1, options.signalLimit ?? 12), 25);
  const today = sydneyCalendarDate(asOf);
  const anchorResult = await getPool().query<{ anchor: string | Date | null }>(WEEKLY_ANCHOR_SQL);
  const anchor = anchorResult.rows[0]?.anchor ? new Date(anchorResult.rows[0].anchor) : null;
  const [opportunities, deadlines, developments] = await Promise.all([
    getRadarPage({ page: 1, opp: '1' }),
    getUpcomingDeadlines(deadlineLimit),
    getPool().query<RawWeeklySignal>(WEEKLY_DEVELOPMENTS_SQL, [(anchor ?? asOf).toISOString()]),
  ]);
  const cleanDevelopments = withCleanTitles(developments.rows)
    .slice(0, signalLimit)
    .map(({ deadlines: itemDeadlines, total: _total, ...row }) => ({
      ...row,
      excerpt: row.allow_excerpt === false ? null : row.excerpt,
      closing_date: primaryClosingDate(itemDeadlines, today),
    }));
  return {
    opportunities,
    deadlines,
    anchor,
    developments: cleanDevelopments,
    totalDevelopments: developments.rows[0]?.total ?? 0,
  };
}
