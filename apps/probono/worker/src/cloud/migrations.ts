import type { Pool } from 'pg';

export type Migration = { name: string; sql: string };

/**
 * Applies each file from `db/migrations/` once, in order. A file carries its own
 * BEGIN and COMMIT and must be idempotent, because a run that stops between the
 * file and its record applies it again.
 */
export async function applyMigrations(pool: Pool, migrations: Migration[]): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS pipeline_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    // In a transaction because Hyperdrive caches plain reads.
    await client.query('BEGIN');
    const { rows } = await client.query<{ name: string }>('SELECT name FROM pipeline_migrations');
    await client.query('COMMIT');
    const done = new Set(rows.map((row) => row.name));
    for (const { name, sql } of migrations) {
      if (done.has(name)) continue;
      await client.query(sql);
      await client.query('INSERT INTO pipeline_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING', [name]);
      applied.push(name);
      console.log(`[migrations] applied ${name}`);
    }
    return applied;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
