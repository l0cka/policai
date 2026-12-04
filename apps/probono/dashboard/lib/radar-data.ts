import { cache } from 'react';
import { getPool } from './db';
import { OPEN_OPPORTUNITY_SQL, sydneyToday } from './deadline-data';
import { primaryClosingDate } from './deadline-model';
import { getRadarSourceStats as readSourceHealthStats } from './health-data';
import { RADAR_PAGE_SIZE, radarPage, type RadarState } from './radar-state';
import { withCleanTitles } from './display-title';

export type NetworkPair = {
  source_name: string;
  source_url: string;
  collection: string;
  n: number;
  opportunities: number;
};

export type NetworkSignal = {
  id: string | number;
  title: string;
  url: string;
  stream: string | null;
  opportunity: boolean;
  published_at: string | Date | null;
  created_at: string | Date;
  source_name: string;
  position?: number;
};

export type RadarRow = {
  id: number;
  title: string;
  url: string;
  blurb: string | null;
  excerpt: string | null;
  stream: string | null;
  opportunity: boolean;
  opportunity_open: boolean;
  opportunity_reason: string | null;
  published_at: string | Date | null;
  created_at: string | Date;
  source_name: string;
  allow_excerpt?: boolean;
  closing_date?: string | null;
};

type RawRadarRow = RadarRow & { deadlines?: unknown };

export type SignalQueryOptions = {
  q?: string;
  stream?: string;
  opportunity?: boolean;
  filtered?: boolean;
  days?: number;
  limit?: number;
  page?: number;
};

function radarWhere(state: RadarState, days?: number) {
  const conditions = [state.filtered === '1' ? 'NOT i.relevant' : 'i.relevant'];
  const args: unknown[] = [];
  if (state.stream) {
    args.push(state.stream);
    conditions.push(`i.stream = $${args.length}`);
  }
  if (state.opp === '1') conditions.push(OPEN_OPPORTUNITY_SQL);
  if (days !== undefined) {
    args.push(days);
    conditions.push(`coalesce(i.published_at, i.created_at) >= now() - ($${args.length}::int * interval '1 day')`);
  }
  if (state.q) {
    args.push(state.q);
    conditions.push(`(i.search @@ websearch_to_tsquery('english', $${args.length}) OR
      to_tsvector('english', s.name) @@ websearch_to_tsquery('english', $${args.length}))`);
  }
  return { where: `WHERE ${conditions.join(' AND ')}`, args };
}

function hydrateRadarRows(rows: RawRadarRow[], today: string): RadarRow[] {
  return withCleanTitles(rows).map(({ deadlines, ...row }) => ({
    ...row,
    excerpt: row.allow_excerpt === false ? null : row.excerpt,
    closing_date: primaryClosingDate(deadlines, today),
  }));
}

export async function getRadarPage(state: RadarState) {
  const { where, args } = radarWhere(state);
  const pool = getPool();
  const { rows: counts } = await pool.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM items i JOIN sources s ON s.id = i.source_id ${where}`,
    args,
  );
  const pagination = radarPage(counts[0].total, state.page);
  const { rows } = await pool.query<RawRadarRow>(
    `SELECT i.id, i.title, i.url, i.blurb,
            CASE WHEN s.allow_excerpt THEN i.excerpt ELSE NULL END AS excerpt,
            s.allow_excerpt,
            i.stream, i.opportunity, i.opportunity_reason,
            ${OPEN_OPPORTUNITY_SQL} AS opportunity_open,
            i.entities->'deadlines' AS deadlines,
            i.published_at, i.created_at, s.name AS source_name
     FROM items i JOIN sources s ON s.id = i.source_id
     ${where} ORDER BY coalesce(i.published_at, i.created_at) DESC, i.id DESC
     LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
    [...args, RADAR_PAGE_SIZE, pagination.offset],
  );
  return { rows: hydrateRadarRows(rows, sydneyToday()), pagination };
}

export async function querySignals(
  options: SignalQueryOptions,
  pool = getPool(),
  today = sydneyToday(),
) {
  const limit = Math.min(Math.max(1, options.limit ?? RADAR_PAGE_SIZE), 50);
  const requestedPage = Math.max(1, options.page ?? 1);
  const state: RadarState = {
    stream: options.stream,
    q: options.q,
    opp: options.opportunity ? '1' : undefined,
    filtered: options.filtered ? '1' : undefined,
    page: requestedPage,
  };
  const { where, args } = radarWhere(state, options.days);
  const { rows: counts } = await pool.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM items i JOIN sources s ON s.id = i.source_id ${where}`,
    args,
  );
  const total = counts[0]?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, pages);
  const offset = (page - 1) * limit;
  const { rows } = await pool.query<RawRadarRow>(
    `SELECT i.id, i.title, i.url, i.blurb,
            CASE WHEN s.allow_excerpt THEN i.excerpt ELSE NULL END AS excerpt,
            s.allow_excerpt,
            i.stream, i.opportunity, i.opportunity_reason,
            ${OPEN_OPPORTUNITY_SQL} AS opportunity_open,
            i.entities->'deadlines' AS deadlines,
            i.published_at, i.created_at, s.name AS source_name
     FROM items i JOIN sources s ON s.id = i.source_id
     ${where} ORDER BY coalesce(i.published_at, i.created_at) DESC, i.id DESC
     LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
    [...args, limit, offset],
  );
  return {
    rows: hydrateRadarRows(rows, today),
    pagination: {
      page,
      pages,
      limit,
      total,
    },
  };
}

export async function getRadarStats() {
  const { rows } = await getPool().query<{ new_week: number; opportunities: number; tracked: number }>(
    `SELECT count(*) FILTER (WHERE coalesce(i.published_at, i.created_at) >= now() - interval '7 days')::int AS new_week,
            count(*) FILTER (WHERE ${OPEN_OPPORTUNITY_SQL})::int AS opportunities,
            count(*)::int AS tracked FROM items i WHERE i.relevant`,
  );
  return rows[0];
}

export const getRadarSourceStats = cache(async () => readSourceHealthStats(getPool()));

export async function getRadarOverview() {
  const [{ rows: networkPairs }, { rows: networkSignals }] = await Promise.all([
    getPool().query<NetworkPair>(
      `SELECT s.name AS source_name, s.url AS source_url,
              coalesce(i.stream, 'unclassified') AS collection, count(*)::int AS n,
              count(*) FILTER (WHERE ${OPEN_OPPORTUNITY_SQL})::int AS opportunities
       FROM items i JOIN sources s ON s.id = i.source_id
       WHERE i.relevant AND coalesce(i.published_at, i.created_at) >= now() - interval '30 days'
       GROUP BY s.name, s.url, coalesce(i.stream, 'unclassified')`,
    ),
    getPool().query<NetworkSignal>(
      `WITH ranked AS (
         SELECT i.id, i.title, i.url, i.stream, i.opportunity,
                i.published_at, i.created_at, s.name AS source_name,
                (row_number() OVER (ORDER BY coalesce(i.published_at, i.created_at) DESC, i.id DESC) - 1)::int AS position
         FROM items i JOIN sources s ON s.id = i.source_id
         WHERE i.relevant AND coalesce(i.published_at, i.created_at) >= now() - interval '30 days'
       )
       SELECT id, title, url, stream, opportunity, published_at, created_at, source_name, position
       FROM ranked
       WHERE opportunity
       ORDER BY position
       LIMIT 200`,
    ),
  ]);
  return {
    networkPairs,
    networkSignals: withCleanTitles(networkSignals),
  };
}
