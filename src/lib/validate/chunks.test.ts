import { describe, expect, it } from 'vitest';
import type { Host } from '@/lib/pipeline/host';
import type { SiteReuse } from '@/lib/watch-coverage/site-reuse';
import type { Policy } from '@/types';
import {
  validateChunkDiffs,
  validateChunkReuseOverrides,
  validateChunksManifest,
} from './chunks';

const POLICIES = [
  {
    id: 'closed-policy',
    sourceUrl: 'https://closed.gov.au/doc',
    verification: {
      source: {
        url: 'https://closed.gov.au/doc',
        contentHash: 'a'.repeat(64),
      },
    },
  },
] as unknown as Policy[];

const SITE_REUSE: SiteReuse[] = [
  {
    host: 'closed.gov.au' as Host,
    status: 'stated',
    terms: { kind: 'all_rights_reserved', summary: 'All rights reserved.' },
    termsUrl: 'https://closed.gov.au/copyright',
    checkedAt: '2026-10-23',
  },
];

describe('chunk validators', () => {
  it('rejects verbatim_full manifest entries when site-reuse is all_rights_reserved without override', () => {
    const report = validateChunksManifest(
      {
        schemaVersion: 1,
        generatedAt: '2026-12-03T00:00:00.000Z',
        embeddingModel: '@cf/baai/bge-m3',
        embeddingDimensions: 1024,
        entries: [
          {
            policyId: 'closed-policy',
            sourceContentHash: 'a'.repeat(64),
            reproductionTier: 'verbatim_full',
            licenceLabel: 'All rights reserved',
            chunkCount: 1,
            generatedAt: '2026-12-03T00:00:00.000Z',
            outline: [
              {
                chunkId: 'closed-policy::s1',
                anchorSlug: 's1',
                locator: 'Section 1',
                headingPath: ['Section 1'],
                clauseKind: 'obligation',
              },
            ],
          },
        ],
      },
      POLICIES,
      SITE_REUSE,
      [],
    );
    expect(report.errors.some((e) => e.includes('verbatim_full is not permitted'))).toBe(true);
  });

  it('accepts valid overrides, pinpoint_excerpt manifest entries, and chunk diffs', () => {
    expect(
      validateChunkReuseOverrides(
        [
          {
            match: { policyId: 'closed-policy' },
            allowVerbatim: false,
            licenceLabel: 'All rights reserved',
            licenceUrl: 'https://closed.gov.au/copyright',
            rationale: 'Keep restricted.',
            approvedBy: 'l0cka',
            approvedAt: '2026-12-03',
          },
        ],
        POLICIES,
      ).errors,
    ).toEqual([]);

    expect(
      validateChunksManifest(
        {
          schemaVersion: 1,
          generatedAt: '2026-12-03T00:00:00.000Z',
          embeddingModel: '@cf/baai/bge-m3',
          embeddingDimensions: 1024,
          entries: [
            {
              policyId: 'closed-policy',
              sourceContentHash: 'a'.repeat(64),
              reproductionTier: 'pinpoint_excerpt',
              licenceLabel: 'All rights reserved',
              chunkCount: 1,
              generatedAt: '2026-12-03T00:00:00.000Z',
              outline: [
                {
                  chunkId: 'closed-policy::s1',
                  anchorSlug: 's1',
                  locator: 'Section 1',
                  headingPath: ['Section 1'],
                  clauseKind: 'obligation',
                },
              ],
            },
          ],
        },
        POLICIES,
        SITE_REUSE,
        [],
      ).errors,
    ).toEqual([]);

    expect(
      validateChunkDiffs(
        {
          schemaVersion: 1,
          generatedAt: '2026-12-03T00:00:00.000Z',
          diffs: {
            'closed-policy': {
              policyId: 'closed-policy',
              previousSourceHash: 'a'.repeat(64),
              newSourceHash: 'b'.repeat(64),
              generatedAt: '2026-12-03T00:00:00.000Z',
              added: [],
              removed: [],
              modified: [],
            },
          },
        },
        POLICIES,
      ).errors,
    ).toEqual([]);
  });
});
