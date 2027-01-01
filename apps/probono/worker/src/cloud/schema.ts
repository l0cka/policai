import type { Pool } from 'pg';

/*
 * The Argus job `neon-sync` replaces Neon's `public` schema with a copy of the
 * Argus database: DROP SCHEMA public CASCADE, then a restore. Once this Worker
 * is the writer, that would delete its work as soon as Argus came back. So the
 * live tables sit in their own schema, which that job never touches.
 *
 * The first run moves them. A rename keeps every row, sequence, index and
 * trigger and needs no copy. The role's search_path then points every query,
 * the site's included, at the new schema.
 */
export const SCHEMA = 'a2j';

const MOVE = `
  ALTER SCHEMA public RENAME TO ${SCHEMA};
  CREATE SCHEMA public;
  DO $$ BEGIN
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET search_path = ${SCHEMA}, public', current_user, current_database());
  END $$;`;

// search_path is read when a connection opens, so every open one is closed.
// Its own connection goes last, which reaches the client as an error.
const RECONNECT = `
  SELECT pg_terminate_backend(pid) FROM pg_stat_activity
  WHERE usename = current_user AND datname = current_database() AND pid <> pg_backend_pid();
  SELECT pg_terminate_backend(pg_backend_pid());`;

async function currentSchema(pool: Pool): Promise<string | null> {
  const client = await pool.connect();
  try {
    // In a transaction because Hyperdrive caches plain reads.
    await client.query('BEGIN');
    const { rows } = await client.query<{ schema: string | null }>('SELECT current_schema() AS schema');
    await client.query('COMMIT');
    return rows[0].schema;
  } finally {
    client.release();
  }
}

async function moveAndReconnect(pool: Pool): Promise<void> {
  const client = await pool.connect();
  client.on('error', () => undefined);
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('a2j-schema-move'))`);
    const { rows } = await client.query<{ moved: boolean }>(
      `SELECT to_regnamespace('${SCHEMA}') IS NOT NULL AS moved`,
    );
    if (!rows[0].moved) await client.query(MOVE);
    await client.query('COMMIT');
    await client.query(RECONNECT).catch(() => undefined);
  } finally {
    client.release(true);
  }
}

/** Makes sure this Worker writes to the live schema, or throws before any write. */
export async function ensureSchema(pool: Pool): Promise<void> {
  if ((await currentSchema(pool)) === SCHEMA) return;
  await moveAndReconnect(pool);
  for (let attempt = 0; attempt < 5; attempt++) {
    const schema = await currentSchema(pool).catch(() => null);
    if (schema === SCHEMA) {
      console.log(`[schema] live tables are in ${SCHEMA}`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
  }
  throw new Error(`database connections do not use the ${SCHEMA} schema`);
}
