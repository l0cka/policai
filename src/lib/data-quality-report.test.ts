import { describe, expect, it } from 'vitest';
import { buildPolicy } from '@/test/factories';
import type { RuleScope } from '@/lib/rule-finder/scope';
import type { Body } from '@/lib/watch-coverage/bodies';
import { parseSiteReuse } from '@/lib/watch-coverage/site-reuse';
import type { CourtRequirement, SourceReview } from '@/types';
import {
  buildDataQualityReport,
  formatDataQualityReport,
} from './data-quality-report';

describe('data-quality-report', () => {
  it('aggregates withheld policies, duplicate summaries, rule scopes, drifted court requirements, reviews, and site reuse', () => {
    const verified = buildPolicy({
      id: 'policy-verified',
      description: 'Original description.',
      aiSummary: 'Original description.',
      verification: {
        status: 'verified',
        checkedAt: '2026-11-01T00:00:00.000Z',
        checkedBy: 'Daniel Alkurdi',
        method: 'manual',
        source: {
          url: 'https://www.example.gov.au/policy',
          contentHash: 'a'.repeat(64),
        },
      },
    });
    const withheld = buildPolicy({
      id: 'policy-withheld',
      description: 'Official description.',
      aiSummary: 'Distinct plain-language summary.',
      verification: {
        status: 'needs_review',
        source: { url: 'https://www.example.gov.au/withheld' },
      },
    });
    const trashed = buildPolicy({
      id: 'policy-trashed',
      status: 'trashed',
    });

    const ruleScopes: RuleScope[] = [
      {
        policyId: 'policy-verified',
        kind: 'not_a_rule',
        note: 'Informational.',
        review: {
          status: 'draft',
          draftedBy: 'agent',
          draftedAt: '2026-11-30',
        },
      },
    ];

    const courtRequirements: CourtRequirement[] = [
      {
        id: 'req-1',
        policyId: 'policy-verified',
        actor: 'litigants',
        modality: 'must',
        action: 'Disclose AI use.',
        conditions: [],
        exceptions: [],
        topics: ['disclosure'],
        source: {
          url: 'https://www.example.gov.au/policy',
          contentHash: 'hash-old',
          locator: 'para 1',
          quote: 'Litigants must disclose AI use.',
        },
        extraction: {
          method: 'ai',
          extractedAt: '2026-08-01T00:00:00.000Z',
          extractedBy: 'agent',
        },
        verification: {
          status: 'verified',
          reviewedAt: '2026-08-01T00:00:00.000Z',
          reviewedBy: 'Daniel Alkurdi',
        },
      },
    ];

    const sourceReviews = [
      { id: 'rev-1', status: 'pending_review' },
      { id: 'rev-2', status: 'published' },
    ] as SourceReview[];

    const bodies = [
      {
        id: 'example',
        name: 'Example',
        jurisdiction: 'federal',
        tier: 'A',
        hosts: ['www.example.gov.au', 'missing.gov.au'],
        scope: { status: 'unassessed' },
      },
    ] as Body[];

    const siteReuse = parseSiteReuse([
      {
        host: 'www.example.gov.au',
        status: 'not_stated',
        checkedAt: '2026-11-01',
        note: 'No statement found.',
      },
    ]);

    const report = buildDataQualityReport({
      policies: [verified, withheld, trashed],
      ruleScopes,
      courtRequirements,
      sourceReviews,
      bodies,
      siteReuse,
    });

    expect(report).toEqual({
      activePolicies: 2,
      withheldPolicyIds: ['policy-withheld'],
      duplicateSummaryPolicyIds: ['policy-verified'],
      unscopedPolicyIds: ['policy-withheld'],
      draftRuleScopePolicyIds: ['policy-verified'],
      driftedCourtRequirementsByPolicy: { 'policy-verified': 1 },
      driftedCourtRequirementCount: 1,
      pendingSourceReviewCount: 1,
      missingSiteReuseHosts: ['missing.gov.au'],
    });

    const formatted = formatDataQualityReport(report);
    expect(formatted).toContain('Policai data quality backlog (2 active policies)');
    expect(formatted).toContain('Withheld / unverified policies: 1');
    expect(formatted).toContain('Rule Finder unscoped policies: 1 (1 draft awaiting review)');
    expect(formatted).toContain('policy-verified: 1');
    expect(formatted).toContain('missing.gov.au');
  });
});
