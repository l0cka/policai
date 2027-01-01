// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectForWorker } from '../../scripts/bundle-projection.mjs';
import {
  getAgencies,
  getCollectionMeta,
  getCommonwealthAgencies,
  getDevelopments,
  getPolicies,
  getSourceCheckTimes,
  getSourceHealth,
  getSourceReviews,
  getTimelineEvents,
} from './data-service';

const BUNDLED_FILES_KEY = Symbol.for('policai.bundledFiles');
const globalWithBundle = globalThis as typeof globalThis & { [BUNDLED_FILES_KEY]?: string };
const now = new Date();

const files = ['data', 'public/data'].flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => path.posix.join(dir, name)),
);

async function publicReads() {
  return {
    policies: await getPolicies(undefined, { now }),
    timeline: await getTimelineEvents(undefined, { now }),
    developments: await getDevelopments(undefined, { now }),
    agencies: await getAgencies(undefined, { now }),
    commonwealthAgencies: await getCommonwealthAgencies({ now }),
    checkTimes: await getSourceCheckTimes(),
    health: await getSourceHealth(),
    meta: await getCollectionMeta(),
    pendingReviews: await getSourceReviews({ status: 'pending_review' }),
  };
}

describe('projectForWorker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete globalWithBundle[BUNDLED_FILES_KEY];
  });

  it('answers every public read as the repository files do', async () => {
    const fromRepository = await publicReads();

    const bundle: Record<string, string> = {};
    for (const file of files) {
      const text = projectForWorker(file, readFileSync(file, 'utf8'));
      if (text !== null) bundle[file] = text;
    }
    globalWithBundle[BUNDLED_FILES_KEY] = JSON.stringify(bundle);
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });

    expect(await publicReads()).toEqual(fromRepository);
    expect(fromRepository.policies.length).toBeGreaterThan(0);
    expect(fromRepository.developments.length).toBeGreaterThan(0);
  }, 30_000);

  it('keeps an open review whole and drops the working notes of a closed one', () => {
    const review = {
      id: 'r1',
      notes: 'internal',
      sourceEvidence: { url: 'https://example.gov.au' },
      proposedRecord: { id: 'p1', title: 'Title', content: 'Full text' },
    };
    const project = (status: string) =>
      JSON.parse(
        projectForWorker('data/source-reviews.json', JSON.stringify([{ ...review, status }]))!,
      )[0];

    expect(project('pending_review')).toEqual({ ...review, status: 'pending_review' });
    expect(project('approved')).toEqual({ ...review, status: 'approved' });
    expect(project('published')).toEqual({
      id: 'r1',
      status: 'published',
      proposedRecord: { id: 'p1', title: 'Title' },
    });
  });

  it('leaves the audit log and approval ledgers out and passes articles through', () => {
    expect(projectForWorker('data/mcp-audit-log.json', '[]')).toBeNull();
    expect(projectForWorker('data/articles/one.md', '# One\n')).toBe('# One\n');
  });
});
