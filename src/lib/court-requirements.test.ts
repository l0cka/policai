import { describe, expect, it } from 'vitest';
import { buildPolicy } from '@/test/factories';
import type { CourtRequirement, PublicCourtRequirement } from '@/types';
import {
  filterCourtRequirements,
  getPublicCourtRequirements,
} from './court-requirements';
import { validateCourtRequirements } from './validate-data';

const sourceHash = 'a'.repeat(64);
const sourceUrl = 'https://example.gov.au/court-guidance';

function pendingRequirement(
  overrides: Partial<CourtRequirement> = {},
): CourtRequirement {
  return {
    id: 'requirement-1',
    policyId: 'court-policy',
    actor: 'Judicial officers',
    modality: 'must_not',
    action: 'Use generative AI to formulate reasons.',
    conditions: [],
    exceptions: [],
    topics: ['reasons'],
    source: {
      url: sourceUrl,
      contentHash: sourceHash,
      locator: 'paragraph 4',
      quote: 'Judicial officers must not use generative AI to formulate reasons.',
    },
    extraction: {
      method: 'ai',
      extractedAt: '2026-08-26T00:00:00Z',
      extractedBy: 'test extractor',
    },
    verification: { status: 'pending_review' },
    ...overrides,
  };
}

describe('court requirements', () => {
  it('filters verified public requirements by legal dimensions', () => {
    const requirement = {
      ...pendingRequirement({ verification: { status: 'verified' } }),
      policy: buildPolicy({
        id: 'court-policy',
        title: 'Court guidance',
        jurisdiction: 'nsw',
        type: 'practice_note',
      }),
    } as PublicCourtRequirement;

    expect(
      filterCourtRequirements([requirement], {
        jurisdiction: 'nsw',
        actor: 'judicial',
        modality: 'must_not',
        topic: 'reasons',
      }),
    ).toEqual([requirement]);
    expect(filterCourtRequirements([requirement], { actor: 'party' })).toEqual(
      [],
    );
  });

  it('withholds pending records and validates source-bound review evidence', () => {
    const policy = buildPolicy({
      id: 'court-policy',
      type: 'practice_note',
      sourceUrl,
      verification: {
        status: 'verified',
        checkedAt: '2026-08-26T00:00:00Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: { url: sourceUrl, contentHash: sourceHash },
      },
    });

    const pending = validateCourtRequirements([pendingRequirement()], [policy]);
    expect(pending.errors).toEqual([]);
    expect(pending.warnings).toEqual([
      expect.stringContaining('await editorial review'),
    ]);

    const invalid = validateCourtRequirements(
      [
        pendingRequirement({
          source: {
            ...pendingRequirement().source,
            contentHash: 'b'.repeat(64),
          },
          verification: { status: 'verified' },
        }),
      ],
      [policy],
    );
    expect(invalid.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('must match the verified policy source'),
        expect.stringContaining('needs a review timestamp'),
        expect.stringContaining('needs a reviewer identity'),
      ]),
    );
  });

  it('reports each malformed field once instead of throwing', () => {
    const policy = buildPolicy({ id: 'court-policy', type: 'practice_note', sourceUrl });
    const source = { ...pendingRequirement().source, url: undefined };
    const report = validateCourtRequirements(
      [
        { ...pendingRequirement(), modality: 'shall', topics: [''], source },
        { ...pendingRequirement({ id: 'requirement-2' }), verification: { status: 'maybe' } },
        null,
      ],
      [policy],
    );

    expect(report.errors).toEqual([
      'requirement-1: topics must contain non-empty strings',
      'requirement-1: source URL must be an allowed official host',
      'requirement-1: invalid modality',
      'requirement-2: invalid verification status',
      'court-requirements[2]: requirement must be an object',
    ]);
  });
});

describe('getPublicCourtRequirements', () => {
  it('attaches only the declared policy fields, not the full record', async () => {
    const requirements = await getPublicCourtRequirements();
    expect(requirements.length).toBeGreaterThan(0);
    for (const { policy } of requirements) {
      expect(Object.keys(policy).sort()).toEqual(
        ['agencies', 'id', 'jurisdiction', 'lastReviewedAt', 'status', 'title'],
      );
    }
  });
});
