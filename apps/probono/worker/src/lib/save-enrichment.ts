import type { Pool } from 'pg';
import { recordRejectedEnrichment } from './reject-enrichment.js';
import { prepareEnrichment, type PreparedEnrichment } from './types.js';

export type SaveResult =
  | { status: 'saved'; notes: string[] }
  | { status: 'rejected'; reason: string }
  | { status: 'missing' };

/** Parse and validate a classifier's raw answer. */
export function parseEnrichment(raw: string): PreparedEnrichment {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    return { ok: false, error: `malformed JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
  const prepared = prepareEnrichment(data);
  return prepared.ok ? prepared : { ok: false, error: `validation failed: ${prepared.error}` };
}

/**
 * Save one answer. An invalid one is recorded as screened out. An invalid
 * deadline is dropped with a note, and the rest of the item still lands.
 */
export async function saveEnrichment(pool: Pool, itemId: number, raw: string): Promise<SaveResult> {
  const prepared = parseEnrichment(raw);
  if (!prepared.ok) {
    await recordRejectedEnrichment(pool, itemId, prepared.error);
    return { status: 'rejected', reason: prepared.error };
  }
  const e = prepared.enrichment;
  const res = await pool.query(
    `UPDATE items SET stream = $2, relevant = $3, blurb = $4, opportunity = $5, opportunity_reason = $6,
       entities = $7, excerpt = COALESCE($8, excerpt), enriched_at = now()
     WHERE id = $1`,
    [itemId, e.stream, e.relevant, e.blurb, e.opportunity, e.opportunity_reason, JSON.stringify(e.entities), e.excerpt],
  );
  if (res.rowCount === 0) return { status: 'missing' };
  const dropped = prepared.dropped.map((d) => `dropped deadline ${JSON.stringify(d.deadline)}: ${d.reason}`);
  return { status: 'saved', notes: [...dropped, ...prepared.notes] };
}
