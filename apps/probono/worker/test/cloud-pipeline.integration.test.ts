import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backup } from '../src/cloud/backup.js';
import { enrichPass } from '../src/cloud/enrich.js';
import { applyMigrations } from '../src/cloud/migrations.js';
import { ensureSchema } from '../src/cloud/schema.js';

const describeWithDatabase = process.env.DATABASE_URL ? describe : describe.skip;

/* The schema move changes a whole database, so these tests get their own. */
const DATABASE = 'a2j_cloud_test';

describeWithDatabase('cloud pipeline (integration)', () => {
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://unused');
  const admin = new pg.Pool({ connectionString: url.href, max: 1 });
  const target = new URL(url.href);
  target.pathname = `/${DATABASE}`;
  let pool: pg.Pool;

  beforeAll(async () => {
    await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DATABASE}`);
    pool = new pg.Pool({ connectionString: target.href, max: 2 });
    pool.on('error', () => undefined);
    await pool.query(readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8'));
    await pool.query(`INSERT INTO sources (name, url, fetch_method, allow_excerpt) VALUES
      ('Open', 'https://open.test/feed', 'rss', true), ('Terms', 'https://terms.test/feed', 'rss', false)`);
    await pool.query(`INSERT INTO items (source_id, url, canonical_url, title) VALUES (1, 'https://open.test/0', 'https://open.test/0', 'Before the move')`);
  });

  afterAll(async () => {
    await pool?.end();
    await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    await admin.end();
  });

  it('moves the tables once, and other connections follow', async () => {
    // Stands in for the site's open connection.
    const site = new pg.Pool({ connectionString: target.href, max: 1 });
    site.on('error', () => undefined);
    await site.query('SELECT 1');

    await ensureSchema(pool);
    await ensureSchema(pool);

    const { rows } = await site.query(`SELECT current_schema() AS schema, (SELECT title FROM items) AS title`);
    expect(rows).toEqual([{ schema: 'a2j', title: 'Before the move' }]);
    await site.end();
  });

  it('survives the Argus sync replacing public', async () => {
    await pool.query(`DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; CREATE TABLE public.items (id int)`);
    await ensureSchema(pool);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM items');
    expect(rows[0].n).toBe(1);
  });

  it('still enforces the source terms after the move', async () => {
    const { rows } = await pool.query(`INSERT INTO items (source_id, url, canonical_url, title, excerpt)
      VALUES (2, 'https://terms.test/1', 'https://terms.test/1', 'No excerpt', 'text') RETURNING id, excerpt`);
    expect(rows[0]).toEqual({ id: 2, excerpt: null });
  });

  it('applies a migration once and records nothing when it fails', async () => {
    const count = { name: 'count', sql: `BEGIN; UPDATE sources SET item_link_pattern = coalesce(item_link_pattern, '') || 'x' WHERE id = 1; COMMIT;` };
    const broken = { name: 'broken', sql: 'BEGIN; UPDATE nowhere SET x = 1; COMMIT;' };
    expect(await applyMigrations(pool, [count])).toEqual(['count']);
    await expect(applyMigrations(pool, [count, broken])).rejects.toThrow('nowhere');
    const { rows } = await pool.query(`SELECT item_link_pattern, (SELECT array_agg(name) FROM pipeline_migrations) AS names FROM sources WHERE id = 1`);
    expect(rows[0]).toEqual({ item_link_pattern: 'x', names: ['count'] });
  });

  it('the menu clean-up touches only that run of that source', async () => {
    await pool.query(`INSERT INTO sources (name, url, fetch_method) VALUES ('CLCNSW', 'https://www.clcnsw.org.au/news', 'firecrawl')`);
    await pool.query(`INSERT INTO items (source_id, url, canonical_url, title, opportunity, created_at)
      SELECT id, 'https://c.test/' || n, 'https://c.test/' || n, 'n' || n, true, t::timestamptz FROM sources,
        (VALUES (1, '2026-12-01T00:00Z'), (2, '2027-01-01T20:01Z')) v(n, t) WHERE name = 'CLCNSW'`);
    await pool.query(readFileSync(new URL('../../db/migrations/2027-01-02-clcnsw-menu-pages.sql', import.meta.url), 'utf8'));
    const { rows } = await pool.query(`SELECT title, relevant, opportunity FROM items WHERE url LIKE 'https://c.test/%' ORDER BY title`);
    expect(rows).toEqual([
      { title: 'n1', relevant: true, opportunity: true },
      { title: 'n2', relevant: false, opportunity: false },
    ]);
  });

  describe('enrichPass', () => {
    const answer = (over: object = {}) => ({
      stream: 'news',
      relevant: true,
      blurb: 'A community legal centre is hiring a solicitor for its tenancy team.',
      opportunity: false,
      opportunity_reason: null,
      entities: { organisations: [], deadlines: [], amounts: [] },
      excerpt: null,
      ...over,
    });
    const reply = (content: string, finish_reason = 'stop') => ({ choices: [{ finish_reason, message: { content } }] });
    const options = { runbook: 'RUNBOOK', schema: { type: 'object' }, intervalMs: 0 };

    beforeEach(async () => {
      await pool.query(`TRUNCATE items RESTART IDENTITY CASCADE`);
      // Excerpts long enough that no page is fetched.
      await pool.query(
        `INSERT INTO items (source_id, url, canonical_url, title, excerpt)
         SELECT 1, 'https://open.test/' || n, 'https://open.test/' || n, 'Item ' || n, repeat('x', 400) FROM generate_series(1, 5) n`,
      );
    });

    it('asks again with the reason when an answer is refused', async () => {
      const run = vi
        .fn()
        .mockResolvedValueOnce(reply('{"stream":"sport"}'))
        .mockResolvedValue(reply(JSON.stringify(answer())));
      expect(await enrichPass(pool, { run }, options)).toEqual({ queued: 5, saved: 5, rejected: 0, failed: 0 });
      expect(run).toHaveBeenCalledTimes(6);
      expect(run.mock.calls[1][1].messages.at(-1).content).toContain('validation failed');
    });

    it('screens out an item whose second answer is refused too', async () => {
      const run = vi.fn().mockResolvedValue(reply('not json'));
      expect(await enrichPass(pool, { run }, options)).toMatchObject({ saved: 0, rejected: 5 });
      const { rows } = await pool.query(`SELECT count(*)::int AS n FROM items WHERE NOT relevant AND blurb LIKE 'Enrichment rejected:%'`);
      expect(rows[0].n).toBe(5);
    });

    it('stops after three failed calls and leaves the items queued', async () => {
      const run = vi.fn().mockRejectedValue(new Error('3040: capacity exceeded'));
      expect(await enrichPass(pool, { run }, options)).toEqual({ queued: 5, saved: 0, rejected: 0, failed: 3 });
      const { rows } = await pool.query('SELECT count(*)::int AS n FROM items WHERE enriched_at IS NULL');
      expect(rows[0].n).toBe(5);
    });

    it('treats an answer that was cut off as a failed call', async () => {
      const run = vi.fn().mockResolvedValue(reply('{"stream":', 'length'));
      expect(await enrichPass(pool, { run }, options)).toMatchObject({ rejected: 0, failed: 3 });
    });
  });

  it('backs up every table and drops copies older than 35 days', async () => {
    const put = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    const list = async () => ({ objects: [{ key: 'daily/2026-11-20.json.gz' }, { key: 'daily/2026-12-31.json.gz' }] });
    const counts = await backup(pool, { put, list, delete: remove }, new Date('2027-01-02T21:05:00Z'));
    expect(counts).toMatchObject({ sources: 3, items: 5 });
    const [key, body] = put.mock.calls[0] as [string, ArrayBuffer];
    expect(key).toBe('daily/2027-01-02.json.gz');
    const saved = JSON.parse(gunzipSync(Buffer.from(body)).toString()) as { tables: { items: object[] } };
    expect(saved.tables.items[0]).toMatchObject({ title: 'Item 1' });
    expect(saved.tables.items[0]).not.toHaveProperty('search');
    expect(remove).toHaveBeenCalledWith(['daily/2026-11-20.json.gz']);
  });
});
