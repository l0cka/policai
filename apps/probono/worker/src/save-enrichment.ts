import { closePool, getPool } from './lib/db.js';
import { readStdin } from './lib/read-stdin.js';
import { saveEnrichment } from './lib/save-enrichment.js';

async function main() {
  const itemId = Number(process.argv[2]);
  if (!Number.isInteger(itemId)) {
    console.error('usage: tsx src/save-enrichment.ts <item_id>  (JSON Enrichment on stdin)');
    process.exit(2);
  }
  const result = await saveEnrichment(getPool(), itemId, await readStdin());
  await closePool();
  if (result.status === 'missing') {
    console.error(`no item with id ${itemId}`);
    process.exit(2);
  }
  if (result.status === 'rejected') {
    console.error(`item ${itemId}: ${result.reason}`);
    process.exit(2);
  }
  for (const note of result.notes) console.error(`item ${itemId}: ${note}`);
  console.log(`saved enrichment for item ${itemId}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
