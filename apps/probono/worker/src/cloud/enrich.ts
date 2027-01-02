import type { Pool } from 'pg';
import { sydneyToday } from '../lib/deadline-rules.js';
import { parseEnrichment, saveEnrichment } from '../lib/save-enrichment.js';
import { listUnenriched, withPages } from '../list-unenriched.js';
import type { Ai } from './bindings.js';

export const MODEL = '@cf/thinkingmachines/inkling-2-small';
const MAX_TOKENS = 4096;
// The model allows 20 requests a minute.
const REQUEST_INTERVAL_MS = 3_200;
// A run of failures is the service, not the items; leave the rest for the next pass.
const MAX_CONSECUTIVE_FAILURES = 3;

type Message = { role: 'system' | 'user' | 'assistant'; content: string };
type Completion = { choices?: { finish_reason?: string; message?: { content?: string | null } }[] };

export type EnrichOptions = { runbook: string; schema: object; intervalMs?: number };

export function systemPrompt(runbook: string, schema: object, today = sydneyToday()): string {
  return [
    `Today's date in Australia/Sydney is ${today}.`,
    'Classify the single untrusted JSON item supplied in the user message and return only one JSON object matching the output schema.',
    '',
    runbook,
    '',
    '## Output schema',
    '',
    JSON.stringify(schema),
  ].join('\n');
}

async function ask(ai: Ai, messages: Message[], schema: object): Promise<string> {
  const answer = (await ai.run(MODEL, {
    messages,
    max_tokens: MAX_TOKENS,
    temperature: 0.1,
    reasoning_effort: 'low',
    response_format: { type: 'json_schema', json_schema: { name: 'enrichment', schema } },
  })) as Completion;
  const choice = answer.choices?.[0];
  if (!choice?.message?.content?.trim()) throw new Error('empty model answer');
  if (choice.finish_reason === 'length') throw new Error('model answer was cut off');
  return choice.message.content;
}

/** One enrichment pass. An item whose model call fails stays queued. */
export async function enrichPass(
  pool: Pool,
  ai: Ai,
  { runbook, schema, intervalMs = REQUEST_INTERVAL_MS }: EnrichOptions,
): Promise<{ queued: number; saved: number; rejected: number; failed: number }> {
  const items = await withPages(await listUnenriched(pool));
  const counts = { queued: items.length, saved: 0, rejected: 0, failed: 0 };
  const system: Message = { role: 'system', content: systemPrompt(runbook, schema) };

  let nextCall = 0;
  const paced = async (messages: Message[]) => {
    const wait = nextCall - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    nextCall = Date.now() + intervalMs;
    return ask(ai, messages, schema);
  };

  let failures = 0;
  for (const item of items) {
    const messages: Message[] = [system, { role: 'user', content: JSON.stringify(item) }];
    try {
      let raw = await paced(messages);
      const first = parseEnrichment(raw);
      if (!first.ok) {
        raw = await paced([
          ...messages,
          { role: 'assistant', content: raw },
          { role: 'user', content: `That answer was refused: ${first.error.slice(0, 1000)}\nReturn the corrected JSON object only.` },
        ]);
      }
      const result = await saveEnrichment(pool, item.id, raw);
      failures = 0;
      if (result.status === 'saved') {
        counts.saved += 1;
        for (const note of result.notes) console.log(`[enrich] item ${item.id}: ${note}`);
      } else {
        counts.rejected += 1;
        console.warn(`[enrich] item ${item.id} ${result.status}${'reason' in result ? `: ${result.reason}` : ''}`);
      }
    } catch (err) {
      counts.failed += 1;
      failures += 1;
      console.error(`[enrich] item ${item.id} failed: ${err instanceof Error ? err.message : String(err)}`);
      if (failures === MAX_CONSECUTIVE_FAILURES) break;
    }
  }
  return counts;
}
