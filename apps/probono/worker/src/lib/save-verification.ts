import type { Pool } from 'pg';
import { applyVerification, mergeVerification, storedList } from './deadline-verify.js';

/*
 * Write one verification back into items.entities. The verdicts are untrusted:
 * they are re-applied here to the item's current deadlines, and only verdicts
 * that pass the save-time deadline rules replace a stored date. The update is a
 * single JSONB write under a row lock; no schema change.
 *
 * Returns null when the item does not exist.
 */
export async function saveVerification(
  pool: Pool,
  itemId: number,
  input: { model: string; output?: unknown },
): Promise<{ notes: string[]; summary: string } | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ entities: Record<string, unknown> | null }>(
      'SELECT entities FROM items WHERE id = $1 FOR UPDATE',
      [itemId],
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }
    const entities = rows[0].entities ?? {};
    const result = applyVerification(storedList(entities.deadlines), input.output);
    const next = mergeVerification(entities, result, input.model);
    await client.query('UPDATE items SET entities = $2 WHERE id = $1', [itemId, JSON.stringify(next)]);
    await client.query('COMMIT');
    const rejected = result.outcomes.flatMap((o) =>
      o.action === 'rejected' ? [`kept ${o.stored.date}; verdict rejected: ${o.reason}`] : [],
    );
    return {
      notes: [...result.notes, ...rejected],
      summary: result.outcomes
        .map((o) => `${o.stored.date}:${o.action}${o.result.status ? `/${o.result.status}` : ''}`)
        .join(' '),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
