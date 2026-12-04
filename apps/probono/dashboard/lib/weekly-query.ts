export const WEEKLY_DEVELOPMENTS_SQL = `
  SELECT i.id, i.title, i.url, i.blurb,
         CASE WHEN s.allow_excerpt THEN i.excerpt ELSE NULL END AS excerpt,
         s.allow_excerpt,
         i.stream, i.opportunity_reason,
         i.entities->'deadlines' AS deadlines,
         i.published_at, i.created_at, s.name AS source_name,
         count(*) OVER()::int AS total
  FROM items i JOIN sources s ON s.id = i.source_id
  WHERE i.relevant
    AND coalesce(i.published_at, i.created_at) >= $1::timestamptz - interval '168 hours'
    AND coalesce(i.published_at, i.created_at) <= $1::timestamptz
  ORDER BY coalesce(i.published_at, i.created_at) DESC, i.id DESC
  LIMIT 12`;

export const WEEKLY_ANCHOR_SQL = `
  SELECT max(created_at) AS anchor FROM ingest_runs WHERE status = 'ok'`;

export function weekWindow(anchorMs: number): { startMs: number; endMs: number } {
  return { startMs: anchorMs - 168 * 3_600_000, endMs: anchorMs };
}

export function isStaleSnapshot(anchorMs: number, nowMs: number): boolean {
  return nowMs - anchorMs > 7 * 86_400_000;
}
