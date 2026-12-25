import { readFileSync } from 'node:fs';
import path from 'node:path';

const HOMES = ['argus', 'github'] as const;
export type CollectorHome = (typeof HOMES)[number];

function parseHome(value: unknown): CollectorHome {
  const home = HOMES.find((candidate) => candidate === value);
  if (!home) throw new Error(`Collector home must be one of ${HOMES.join(', ')}; got ${JSON.stringify(value)}`);
  return home;
}

/**
 * Why this scheduled run must not collect, or null when it may.
 *
 * `ops/collector/home.json` on main names the one place that publishes
 * collection PRs. Argus resets to main before each run, so once the file says
 * `github` its timer finds nothing to do, including the catch-up run after a
 * power cut. Argus sets no `POLICAI_COLLECTOR_HOME`, so unset means Argus.
 * GitHub may always collect: its publish job checks the same file.
 */
export function collectorHomeRefusal(
  rootDir: string,
  env: Record<string, string | undefined>,
): string | null {
  if (!env.POLICAI_COLLECTOR_STATE) return null;
  const runner = parseHome(env.POLICAI_COLLECTOR_HOME || 'argus');
  const file = path.join(rootDir, 'ops', 'collector', 'home.json');
  const home = parseHome(JSON.parse(readFileSync(file, 'utf8')).home);
  return runner === 'argus' && home === 'github'
    ? 'Collection runs on GitHub (ops/collector/home.json); this host collects nothing.'
    : null;
}
