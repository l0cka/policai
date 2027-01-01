import type { Pool } from 'pg';
import type { Bucket } from './bindings.js';

const PREFIX = 'daily/';
const KEEP_DAYS = 35;

// Table names, in the order a restore must insert them.
const TABLES = ['sources', 'items', 'tags', 'item_tags', 'digests', 'ingest_runs'] as const;

/** Every table as gzipped JSON, one object per day, kept for 35 days. */
export async function backup(pool: Pool, bucket: Bucket, now = new Date()): Promise<Record<string, number>> {
  const client = await pool.connect();
  const tables: Record<string, unknown[]> = {};
  try {
    // One snapshot across the tables.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for (const table of TABLES) {
      // `search` is generated, so a restore cannot insert it.
      const { rows } = await client.query<{ row: unknown }>(`SELECT to_jsonb(t) - 'search' AS row FROM ${table} t`);
      tables[table] = rows.map((r) => r.row);
    }
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  if (tables.items.length === 0) throw new Error('refusing to back up an empty items table');

  const body = new Blob([JSON.stringify({ taken_at: now.toISOString(), tables })]);
  const gzipped = await new Response(body.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  await bucket.put(`${PREFIX}${now.toISOString().slice(0, 10)}.json.gz`, gzipped);

  const oldest = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const { objects } = await bucket.list({ prefix: PREFIX });
  const expired = objects.map((o) => o.key).filter((key) => key.slice(PREFIX.length, PREFIX.length + 10) < oldest);
  if (expired.length > 0) await bucket.delete(expired);
  return Object.fromEntries(TABLES.map((table) => [table, tables[table].length]));
}
