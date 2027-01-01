import { z } from 'zod';
import { closePool, getPool } from './lib/db.js';
import { readStdin } from './lib/read-stdin.js';
import { saveVerification } from './lib/save-verification.js';

/* Stdin carries {"model": "...", "output": {"verdicts": [...]}} from verify-deadlines.ts. */
const InputSchema = z.object({
  model: z.string().min(1).max(100),
  output: z.unknown(),
});

async function main() {
  const itemId = Number(process.argv[2]);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    console.error('usage: tsx src/save-deadline-verification.ts <item_id>  (JSON verification on stdin)');
    process.exit(2);
  }
  let input: z.infer<typeof InputSchema>;
  try {
    const parsed = InputSchema.safeParse(JSON.parse(await readStdin()));
    if (!parsed.success) throw new Error(parsed.error.message);
    input = parsed.data;
  } catch (err) {
    console.error(`malformed verification: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }

  const saved = await saveVerification(getPool(), itemId, input);
  await closePool();
  if (!saved) {
    console.error(`no item with id ${itemId}`);
    process.exit(2);
  }
  for (const note of saved.notes) console.error(`item ${itemId}: ${note}`);
  console.log(`verified item ${itemId}: ${saved.summary}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
