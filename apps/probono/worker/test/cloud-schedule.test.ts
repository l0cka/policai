import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

vi.mock('../../RUNBOOK.md', () => ({ default: 'runbook' }));

it('wrangler.jsonc schedules exactly the crons the Worker knows', async () => {
  const { SCHEDULE } = await import('../src/cloud/worker.js');
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const crons = JSON.parse(/"crons": (\[[^\]]*\])/.exec(config)![1]) as string[];
  expect(crons.sort()).toEqual(Object.keys(SCHEDULE).sort());
});
