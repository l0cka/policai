import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('keeps the A2J worker copy of robots.ts identical', () => {
  const copy = readFileSync('apps/probono/worker/src/lib/robots.ts', 'utf8');
  expect(copy.replace(/^(?:\/\/.*\n)+/, '')).toBe(readFileSync('src/lib/pipeline/robots.ts', 'utf8'));
});
