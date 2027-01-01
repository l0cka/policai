import type { Pool } from 'pg';
import { saveVerification } from '../lib/save-verification.js';
import { listDeadlinesToVerify } from '../list-deadlines-to-verify.js';
import { proposeVerifications } from '../verify-deadlines.js';

const BATCH = 25;

/** One deadline-verification pass: read each page, check its dates, save the verdicts. */
export async function verifyPass(pool: Pool): Promise<{ due: number; saved: number; failed: number }> {
  const items = await listDeadlinesToVerify(BATCH, pool);
  const { proposals, notes } = await proposeVerifications(items);
  for (const n of notes) console.log(`[verify] item ${n.item_id}: ${n.note}`);
  const counts = { due: items.length, saved: 0, failed: 0 };
  for (const { item_id, model, output } of proposals) {
    try {
      const saved = await saveVerification(pool, item_id, { model, output });
      counts.saved += saved ? 1 : 0;
      for (const note of saved?.notes ?? []) console.log(`[verify] item ${item_id}: ${note}`);
    } catch (err) {
      counts.failed += 1;
      console.error(`[verify] item ${item_id} not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return counts;
}
