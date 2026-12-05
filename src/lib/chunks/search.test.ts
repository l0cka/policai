import { describe, expect, it } from 'vitest';
import type { Host } from '@/lib/pipeline/host';
import type { RuleScope } from '@/lib/rule-finder/scope';
import type { SiteReuse } from '@/lib/watch-coverage/site-reuse';
import type { CourtRequirement, Policy } from '@/types';
import { fuseReciprocalRank, searchPolicyClauses } from './search';

const POLICIES: Policy[] = [
  {
    id: 'nsw-supreme-court-sc-gen-23',
    title: 'Practice Note SC Gen 23 — Use of Generative Artificial Intelligence',
    description: 'Supreme Court of NSW practice note governing GenAI in proceedings.',
    content: 'Generative AI must not be used to draft affidavits.',
    jurisdiction: 'nsw',
    type: 'practice_note',
    status: 'active',
    dates: [{ type: 'effective', date: '2025-02-03', precision: 'day', primary: true }],
    agencies: ['Supreme Court of New South Wales'],
    themes: ['courts-and-tribunals', 'generative-ai'],
    tags: ['courts'],
    sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
    verification: {
      status: 'verified',
      method: 'manual',
      checkedAt: '2026-11-01T00:00:00.000Z',
      source: {
        url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
        contentHash: 'a'.repeat(64),
      },
    },
  } as unknown as Policy,
  {
    id: 'federal-privacy-act-app-1-7',
    title: 'Privacy and Other Legislation Amendment Act 2024',
    description: 'Introduces APP 1.7 automated decision-making transparency.',
    content: 'APP 1.7 requires APP entities to include automated decision-making information in their privacy policy.',
    jurisdiction: 'federal',
    type: 'legislation',
    status: 'active',
    dates: [{ type: 'commenced', date: '2024-12-10', precision: 'day', primary: true }],
    agencies: ['Office of the Australian Information Commissioner'],
    themes: ['privacy-and-data'],
    tags: ['privacy'],
    sourceUrl: 'https://www.oaic.gov.au/app-1-7',
    verification: {
      status: 'verified',
      method: 'manual',
      checkedAt: '2026-11-01T00:00:00.000Z',
      source: {
        url: 'https://www.oaic.gov.au/app-1-7',
        contentHash: 'b'.repeat(64),
      },
    },
  } as unknown as Policy,
];

const COURT_REQS: CourtRequirement[] = [
  {
    id: 'sc-gen-23-affidavit',
    policyId: 'nsw-supreme-court-sc-gen-23',
    actor: 'Practitioners and litigants',
    modality: 'must_not',
    action: 'Use generative AI to generate the content of affidavits or witness statements.',
    conditions: [],
    exceptions: [],
    topics: ['affidavits'],
    source: {
      url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      contentHash: 'a'.repeat(64),
      locator: 'Paragraph 9',
      quote: 'Generative AI must not be used to generate the content of an affidavit or witness statement.',
    },
    extraction: {
      method: 'manual',
      extractedAt: '2026-11-01T00:00:00.000Z',
      extractedBy: 'editor',
    },
    verification: {
      status: 'verified',
      reviewedAt: '2026-11-01T00:00:00.000Z',
      reviewedBy: 'l0cka',
    },
  },
];

const SITE_REUSE: SiteReuse[] = [
  {
    host: 'www.oaic.gov.au' as Host,
    status: 'stated',
    terms: { kind: 'creative_commons', licence: 'CC-BY-4.0' as never },
    termsUrl: 'https://www.oaic.gov.au/copyright',
    checkedAt: '2026-10-22',
  },
];

describe('searchPolicyClauses', () => {
  it('finds exact pinpointed NSW court affidavit clauses in lexical mode and respects licence tiers', async () => {
    const res = await searchPolicyClauses(
      { q: 'NSW affidavit generative AI', jurisdiction: 'nsw' },
      {
        policies: POLICIES,
        courtRequirements: COURT_REQS,
        ruleScopes: [],
        siteReuse: SITE_REUSE,
        overrides: [],
        bindings: {},
      },
    );

    expect(res.mode).toBe('lexical');
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0].policyId).toBe('nsw-supreme-court-sc-gen-23');
    expect(res.results[0].locator).toBe('Paragraph 9');
    expect(res.results[0].reproductionTier).toBe('pinpoint_excerpt');
    expect(res.results[0].text).toBeUndefined();
  });

  it('fuses Vectorize + R2 candidates via RRF and filters out withheld policies', async () => {
    const res = await searchPolicyClauses(
      { q: 'APP 1.7 automated decision privacy' },
      {
        policies: [POLICIES[1]],
        courtRequirements: [],
        ruleScopes: [
          {
            policyId: 'federal-privacy-act-app-1-7',
            kind: 'rule',
            legalForce: 'binding',
            appliesTo: ['privacy_act_entity'],
            scope: {
              quote:
                'APP 1.7 requires APP entities to include automated decision-making information in their privacy policy.',
              pinpoint: 'APP 1.7',
              url: 'https://www.oaic.gov.au/app-1-7',
            },
            review: {
              status: 'reviewed',
              draftedBy: 'agent',
              draftedAt: '2026-11-01',
              reviewedBy: 'l0cka',
              reviewedAt: '2026-11-01',
            },
          },
        ],
        siteReuse: SITE_REUSE,
        overrides: [],
        bindings: {
          ai: {
            run: async () => ({ data: [[0.1, 0.2, 0.3]] }),
          },
          vectorize: {
            query: async () => ({
              matches: [
                {
                  id: 'withheld-policy::s1',
                  score: 0.99,
                  metadata: {
                    chunkId: 'withheld-policy::s1',
                    policyId: 'withheld-policy',
                  },
                },
                {
                  id: 'f'.repeat(48),
                  score: 0.91,
                  metadata: {
                    chunkId: 'federal-privacy-act-app-1-7::scope-app-1-7',
                    policyId: 'federal-privacy-act-app-1-7',
                  },
                },
              ],
            }),
          },
          r2: {
            get: async () => null,
          },
        },
      },
    );

    expect(res.mode).toBe('hybrid');
    expect(res.results.map((r) => r.policyId)).toEqual([
      'federal-privacy-act-app-1-7',
    ]);
    expect(res.results[0].reproductionTier).toBe('verbatim_full');
    expect(res.results[0].text).toContain('APP 1.7');
  });

  it('never fabricates chunks from editorial summaries when no official bundle or verified clauses exist', async () => {
    const res = await searchPolicyClauses(
      { q: 'APP 1.7 automated decision privacy' },
      {
        policies: [POLICIES[1]],
        courtRequirements: [],
        ruleScopes: [],
        siteReuse: SITE_REUSE,
        overrides: [],
        bindings: {},
      },
    );

    expect(res.results).toEqual([]);
  });

  it('restricts lexical and hybrid results strictly to policyIds when provided', async () => {
    const lexical = await searchPolicyClauses(
      {
        q: 'affidavit generative AI',
        policyIds: ['federal-privacy-act-app-1-7'],
      },
      {
        policies: POLICIES,
        courtRequirements: COURT_REQS,
        ruleScopes: [],
        siteReuse: SITE_REUSE,
        overrides: [],
        bindings: {},
      },
    );
    expect(lexical.results).toEqual([]);

    const hybrid = await searchPolicyClauses(
      {
        q: 'generative AI',
        policyIds: ['nsw-supreme-court-sc-gen-23'],
      },
      {
        policies: POLICIES,
        courtRequirements: COURT_REQS,
        ruleScopes: [],
        siteReuse: SITE_REUSE,
        overrides: [],
        bindings: {
          ai: {
            run: async () => ({ data: [[0.1, 0.2, 0.3]] }),
          },
          vectorize: {
            query: async () => ({
              matches: [
                {
                  id: 'b'.repeat(48),
                  score: 0.98,
                  metadata: {
                    chunkId: 'federal-privacy-act-app-1-7::scope-app-1-7',
                    policyId: 'federal-privacy-act-app-1-7',
                  },
                },
                {
                  id: 'a'.repeat(48),
                  score: 0.85,
                  metadata: {
                    chunkId: 'nsw-supreme-court-sc-gen-23::req-sc-gen-23-affidavit',
                    policyId: 'nsw-supreme-court-sc-gen-23',
                  },
                },
              ],
            }),
          },
          r2: {
            get: async () => null,
          },
        },
      },
    );
    expect(hybrid.mode).toBe('hybrid');
    expect(hybrid.results.map((r) => r.policyId)).toEqual([
      'nsw-supreme-court-sc-gen-23',
    ]);
  });

  it('paginates lexical results with offset while total stays the full match count', async () => {
    const ruleScopes: RuleScope[] = [
      {
        policyId: 'nsw-supreme-court-sc-gen-23',
        kind: 'rule',
        legalForce: 'binding',
        appliesTo: ['court_user'],
        scope: {
          quote:
            'Generative AI must not be used in proceedings without disclosure.',
          pinpoint: 'Paragraph 4',
          url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
        },
        review: {
          status: 'reviewed',
          draftedBy: 'agent',
          draftedAt: '2026-11-01',
          reviewedBy: 'l0cka',
          reviewedAt: '2026-11-01',
        },
      },
    ];
    const deps = {
      policies: POLICIES,
      courtRequirements: COURT_REQS,
      ruleScopes,
      siteReuse: SITE_REUSE,
      overrides: [],
      bindings: {},
    };
    const baseline = await searchPolicyClauses(
      { q: 'generative AI', limit: 30 },
      deps,
    );
    expect(baseline.total).toBeGreaterThanOrEqual(2);

    const firstPage = await searchPolicyClauses(
      { q: 'generative AI', limit: 1 },
      deps,
    );
    const secondPage = await searchPolicyClauses(
      { q: 'generative AI', limit: 1, offset: 1 },
      deps,
    );
    const pastEnd = await searchPolicyClauses(
      { q: 'generative AI', limit: 1, offset: 99 },
      deps,
    );

    expect(firstPage.total).toBe(baseline.total);
    expect(secondPage.total).toBe(baseline.total);
    expect(firstPage.results).toHaveLength(1);
    expect(secondPage.results).toHaveLength(1);
    expect(secondPage.results[0].chunkId).toBe(baseline.results[1].chunkId);
    expect(pastEnd.results).toEqual([]);
  });

  it('computes reciprocal rank fusion monotonically', () => {
    expect(fuseReciprocalRank(1, 1)).toBeGreaterThan(fuseReciprocalRank(1, 10));
    expect(fuseReciprocalRank(1, undefined)).toBeGreaterThan(
      fuseReciprocalRank(5, undefined),
    );
  });
});
