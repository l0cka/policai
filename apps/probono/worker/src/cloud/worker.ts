import pg from 'pg';
import redfern from '../../../db/migrations/2026-10-19-retire-redfern-legal-centre.sql';
import clcnswMenu from '../../../db/migrations/2027-01-02-clcnsw-menu-pages.sql';
import runbook from '../../../RUNBOOK.md';
import schema from '../../enrichment-item.schema.json' with { type: 'json' };
import { exitCode, ingestAll } from '../fetch-all.js';
import { replaceScraper } from '../lib/firecrawl-client.js';
import { urlGate } from '../lib/public-fetch.js';
import { backup } from './backup.js';
import type { Env } from './bindings.js';
import { enrichPass } from './enrich.js';
import { applyMigrations, type Migration } from './migrations.js';
import { robotsGate } from './robots-gate.js';
import { ensureSchema } from './schema.js';
import { browserScraper } from './scrape.js';
import { verifyPass } from './verify.js';

/* A Worker may hold six connections open at once, the database's included. */
const INGEST_CONCURRENCY = 4;

// Add a new file from db/migrations/ here; the next run applies it.
const MIGRATIONS: Migration[] = [
  { name: '2026-10-19-retire-redfern-legal-centre', sql: redfern },
  { name: '2027-01-02-clcnsw-menu-pages', sql: clcnswMenu },
];

type Report = { ok: boolean; [key: string]: unknown };
type Job = (pool: pg.Pool, env: Env) => Promise<Report>;

const JOBS: Record<string, Job> = {
  async ingest(pool) {
    const { sources } = await ingestAll(pool, INGEST_CONCURRENCY);
    const failed = sources.filter((s) => s.status === 'failed');
    return {
      ok: exitCode(sources) === 0,
      sources: sources.length,
      items_new: sources.reduce((sum, s) => sum + s.items_new, 0),
      failed: failed.map((s) => `${s.name}: ${s.error}`),
    };
  },
  async enrich(pool, env) {
    const counts = await enrichPass(pool, env.AI, { runbook, schema });
    return { ok: counts.failed === 0, ...counts };
  },
  async verify(pool) {
    const counts = await verifyPass(pool);
    return { ok: counts.failed === 0, ...counts };
  },
  async backup(pool, env) {
    return { ok: true, rows: await backup(pool, env.BACKUPS) };
  },
};

// Cron expressions are UTC; wrangler.jsonc lists the same four.
export const SCHEDULE: Record<string, keyof typeof JOBS> = {
  '0 20 * * *': 'ingest',
  '20 */4 * * *': 'enrich',
  '45 20 * * *': 'verify',
  '5 21 * * *': 'backup',
};

const worker = {
  // Placement moves only fetch() to Sydney, never scheduled(), so the cron
  // calls this same Worker through its SELF binding.
  async scheduled(controller: { cron: string }, env: Env): Promise<void> {
    const job = SCHEDULE[controller.cron];
    if (!job) throw new Error(`no job for cron ${controller.cron}`);
    const response = await env.SELF.fetch(`https://a2j-pipeline/${job}`, { method: 'POST' });
    if (!response.ok) throw new Error(`${job} answered ${response.status}: ${(await response.text()).slice(0, 1000)}`);
  },

  // Reachable only through SELF: the Worker has no route or workers.dev URL.
  async fetch(request: Request, env: Env): Promise<Response> {
    const name = new URL(request.url).pathname.slice(1);
    if (!Object.hasOwn(JOBS, name)) return new Response('Not found', { status: 404 });
    replaceScraper(browserScraper(env.BROWSER));
    // A Worker may not reuse a socket another request opened, so each run has its own pool.
    const pool = new pg.Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 2 });
    pool.on('error', (err) => console.warn(`[db] idle connection closed: ${err.message}`));
    try {
      await ensureSchema(pool);
      await applyMigrations(pool, MIGRATIONS);
      const report = await urlGate.run(robotsGate(), () => JOBS[name](pool, env));
      console.log(JSON.stringify({ job: name, ...report }));
      return Response.json(report, { status: report.ok ? 200 : 500 });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error(JSON.stringify({ job: name, ok: false, error }));
      return Response.json({ ok: false, error }, { status: 500 });
    } finally {
      await pool.end();
    }
  },
};

export default worker;
