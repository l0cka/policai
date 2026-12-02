import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import { getCloudflareContext } from '@opennextjs/cloudflare';

interface HyperdriveBinding {
  connectionString: string;
}

interface CloudflareEnv {
  HYPERDRIVE_AUDIT?: HyperdriveBinding;
}

export type DbQuery = <R extends QueryResultRow>(
  text: string,
  values?: readonly unknown[],
) => Promise<QueryResult<R>>;

function onWorkers(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
}

function readWorkersHyperdriveUrl(): string | undefined {
  if (!onWorkers()) return undefined;
  return (getCloudflareContext().env as CloudflareEnv).HYPERDRIVE_AUDIT?.connectionString;
}

export function resolveConnectionString(env?: CloudflareEnv): string {
  const fromExplicit = env?.HYPERDRIVE_AUDIT?.connectionString;
  if (fromExplicit) return fromExplicit;
  const fromWorkers = readWorkersHyperdriveUrl();
  if (fromWorkers) return fromWorkers;
  const fromEnv = process.env.DATABASE_URL?.trim();
  if (fromEnv) return fromEnv;
  throw new Error('DATABASE_URL or HYPERDRIVE_AUDIT binding is required');
}

export async function withDb<T>(
  fn: (query: DbQuery) => Promise<T>,
  env?: CloudflareEnv,
): Promise<T> {
  const pool = new Pool({
    connectionString: resolveConnectionString(env),
    max: 5,
  });
  try {
    return await fn((text, values) => pool.query(text, values ? [...values] : undefined));
  } finally {
    await pool.end();
  }
}

export async function withDbTransaction<T>(
  fn: (query: DbQuery) => Promise<T>,
  env?: CloudflareEnv,
): Promise<T> {
  const pool = new Pool({
    connectionString: resolveConnectionString(env),
    max: 2,
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn((text, values) =>
      client.query(text, values ? [...values] : undefined),
    );
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
