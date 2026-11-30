import { Pool, type QueryResult, type QueryResultRow } from 'pg';

interface HyperdriveBinding {
  connectionString: string;
}

interface CloudflareEnv {
  HYPERDRIVE_AUDIT?: HyperdriveBinding;
}

export function resolveConnectionString(env?: CloudflareEnv): string {
  const fromHyperdrive = env?.HYPERDRIVE_AUDIT?.connectionString;
  if (fromHyperdrive) return fromHyperdrive;
  const fromEnv = process.env.DATABASE_URL?.trim();
  if (fromEnv) return fromEnv;
  throw new Error('DATABASE_URL or HYPERDRIVE_AUDIT binding is required');
}

export async function withDb<T>(
  fn: (query: <R extends QueryResultRow>(text: string, values?: readonly unknown[]) => Promise<QueryResult<R>>) => Promise<T>,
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
