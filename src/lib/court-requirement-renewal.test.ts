/* @vitest-environment node */

import { describe, expect, it } from 'vitest';
import { buildPolicy } from '@/test/factories';
import type { CourtRequirement, Policy } from '@/types';
import { renewableCourtRequirements, renewCourtRequirements } from './court-requirement-renewal';

const URL_ = 'https://example.gov.au/court-guidance';
const OLD = 'a'.repeat(64);
const NEW = 'b'.repeat(64);

function requirement(id: string, quote: string, overrides: Partial<CourtRequirement> = {}): CourtRequirement {
  return {
    id,
    policyId: 'court-policy',
    actor: 'Parties',
    modality: 'must_not',
    action: 'Use generative AI to write evidence.',
    conditions: [],
    exceptions: [],
    topics: ['evidence'],
    source: { url: URL_, contentHash: OLD, locator: 'paragraph 4', quote },
    extraction: { method: 'ai', extractedAt: '2026-08-26T00:00:00Z', extractedBy: 'test extractor' },
    verification: { status: 'verified', reviewedAt: '2026-08-26T00:00:00Z', reviewedBy: 'First Reviewer', notes: 'Verbatim.' },
    ...overrides,
  };
}

function policy(contentHash: string): Policy {
  return buildPolicy({
    id: 'court-policy',
    type: 'practice_note',
    sourceUrl: URL_,
    verification: { status: 'verified', checkedAt: '2027-01-02T00:00:00Z', source: { url: URL_, contentHash } },
  });
}

const kept = requirement('kept', 'Parties must not use AI:(a) to write evidence.');
const reworded = requirement('reworded', 'Parties must not use AI to rephrase evidence.');
const text = 'Parties must not use AI:\n (a) to write\n evidence. Parties should not use AI to rephrase evidence.';

describe('renewableCourtRequirements', () => {
  it('lists only requirements whose exact words are still in the source', () => {
    const listed = renewableCourtRequirements([kept, reworded], policy(OLD), text);
    expect(listed.map(({ id }) => id)).toEqual(['kept']);
  });

  it('leaves out pending, other-record and already detached requirements', () => {
    const quote = kept.source.quote;
    const listed = renewableCourtRequirements(
      [
        requirement('pending', quote, { verification: { status: 'pending_review' } }),
        requirement('other', quote, { policyId: 'another-policy' }),
        requirement('detached', quote, { source: { ...kept.source, contentHash: 'c'.repeat(64) } }),
      ],
      policy(OLD),
      text,
    );
    expect(listed).toEqual([]);
  });
});

describe('renewCourtRequirements', () => {
  const courtRequirements = renewableCourtRequirements([kept, reworded], policy(OLD), text);
  const review = { id: 'source-review-1', courtRequirements };

  it('moves the signed ones to the new source and returns the rest to review', () => {
    const [first, second] = renewCourtRequirements([kept, reworded], policy(NEW), review);
    expect(first.source.contentHash).toBe(NEW);
    expect(first.verification).toMatchObject({ status: 'verified', reviewedBy: 'First Reviewer' });
    expect(first.verification.notes).toContain('source-review-1');
    expect(second.source.contentHash).toBe(OLD);
    expect(second.verification.status).toBe('pending_review');
  });

  it('does not renew a requirement edited after the review was staged', () => {
    const edited = { ...kept, action: 'Use generative AI freely.' };
    const [result] = renewCourtRequirements([edited], policy(NEW), review);
    expect(result.verification.status).toBe('pending_review');
  });

  it('returns every requirement to review when the signature covers none', () => {
    const [result] = renewCourtRequirements([kept], policy(NEW), { id: 'source-review-2' });
    expect(result.verification.status).toBe('pending_review');
  });

  it('changes nothing when repeated, or when the source did not change', () => {
    const once = renewCourtRequirements([kept, reworded], policy(NEW), review);
    expect(renewCourtRequirements(once, policy(NEW), review)).toEqual(once);
    expect(renewCourtRequirements([kept], policy(OLD), review)).toEqual([kept]);
  });
});
