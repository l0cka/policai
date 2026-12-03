import { describe, expect, it } from 'vitest';
import { diffChunkBundles } from './diff';
import type { PolicyChunk, PolicyChunkBundle } from './types';

function makeChunk(overrides: Partial<PolicyChunk> & { id: string; locator: string; chunkHash: string; excerpt: string }): PolicyChunk {
  return {
    policyId: 'nsw-sc-gen-23',
    sequence: 0,
    sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
    sourceContentHash: 'a'.repeat(64),
    reproductionTier: 'pinpoint_excerpt',
    licenceLabel: 'Custom terms',
    headingPath: ['Part 2 — General'],
    anchorSlug: overrides.id.split('::').at(-1) ?? 'c1',
    clauseKind: 'obligation',
    themes: [],
    tokenEstimate: 50,
    ...overrides,
  };
}

function makeBundle(sourceContentHash: string, chunks: PolicyChunk[]): PolicyChunkBundle {
  return {
    schemaVersion: 1,
    policyId: 'nsw-sc-gen-23',
    policyTitle: 'Practice Note SC Gen 23',
    jurisdiction: 'nsw',
    policyType: 'practice_note',
    legalForce: 'binding',
    sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
    sourceContentHash,
    reproductionTier: 'pinpoint_excerpt',
    licenceLabel: 'Custom terms',
    generatedAt: '2026-12-03T00:00:00.000Z',
    chunkCount: chunks.length,
    chunks,
  };
}

describe('diffChunkBundles', () => {
  it('classifies unchanged, locator-modified, added, and removed clauses accurately', () => {
    const previous = makeBundle('1'.repeat(64), [
      makeChunk({
        id: 'nsw-sc-gen-23::p1',
        sequence: 0,
        locator: 'Paragraph 1',
        chunkHash: 'a'.repeat(64),
        excerpt: 'Unchanged commencement clause.',
      }),
      makeChunk({
        id: 'nsw-sc-gen-23::p9',
        sequence: 1,
        locator: 'Paragraph 9',
        chunkHash: 'b'.repeat(64),
        excerpt: 'Generative AI must not be used to draft affidavits.',
      }),
      makeChunk({
        id: 'nsw-sc-gen-23::p14',
        sequence: 2,
        locator: 'Paragraph 14',
        chunkHash: 'c'.repeat(64),
        excerpt: 'Legacy transitional review clause removed in 2026.',
      }),
    ]);

    const next = makeBundle('2'.repeat(64), [
      makeChunk({
        id: 'nsw-sc-gen-23::p1',
        sequence: 0,
        locator: 'Paragraph 1',
        chunkHash: 'a'.repeat(64),
        excerpt: 'Unchanged commencement clause.',
      }),
      makeChunk({
        id: 'nsw-sc-gen-23::p9',
        sequence: 1,
        locator: 'Paragraph 9',
        chunkHash: 'd'.repeat(64),
        excerpt: 'Generative AI must not be used to draft affidavits or witness statements.',
      }),
      makeChunk({
        id: 'nsw-sc-gen-23::p18',
        sequence: 2,
        locator: 'Paragraph 18',
        chunkHash: 'e'.repeat(64),
        excerpt: 'New disclosure annexure requirement for expert reports.',
      }),
    ]);

    const diff = diffChunkBundles(previous, next, '2026-12-03T01:00:00.000Z');
    expect(diff.modified).toHaveLength(1);
    expect(diff.modified[0].locator).toBe('Paragraph 9');
    expect(diff.modified[0].previousChunkHash).toBe('b'.repeat(64));
    expect(diff.modified[0].newChunkHash).toBe('d'.repeat(64));
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0].locator).toBe('Paragraph 18');
    expect(diff.removed).toHaveLength(1);
    expect(diff.removed[0].locator).toBe('Paragraph 14');
  });
});
