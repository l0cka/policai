import { describe, expect, it } from 'vitest';
import type { SiteReuse } from '@/lib/watch-coverage/site-reuse';
import type { Host } from '@/lib/pipeline/host';
import {
  MAX_PINPOINT_EXCERPT_CHARS,
  boundPinpointExcerpt,
  resolveChunkReproductionTier,
  sanitizeBundleForPublic,
} from './licence';
import type { ChunkReuseOverride, PolicyChunkBundle } from './types';

const SITE_REUSE: SiteReuse[] = [
  {
    host: 'www.dta.gov.au' as Host,
    status: 'stated',
    terms: { kind: 'creative_commons', licence: 'CC-BY-4.0' as never },
    termsUrl: 'https://www.dta.gov.au/copyright',
    checkedAt: '2026-10-23',
  },
  {
    host: 'restricted.gov.au' as Host,
    status: 'stated',
    terms: { kind: 'creative_commons', licence: 'CC-BY-NC-ND-4.0' as never },
    termsUrl: 'https://restricted.gov.au/copyright',
    checkedAt: '2026-10-23',
  },
  {
    host: 'closed.gov.au' as Host,
    status: 'stated',
    terms: { kind: 'all_rights_reserved', summary: 'All rights reserved.' },
    termsUrl: 'https://closed.gov.au/copyright',
    checkedAt: '2026-10-23',
  },
  {
    host: 'www.asic.gov.au' as Host,
    status: 'stated',
    terms: { kind: 'custom', summary: 'CC BY 4.0 for regulatory guides.' },
    termsUrl: 'https://www.asic.gov.au/copyright',
    checkedAt: '2026-10-23',
  },
  {
    host: 'www.homeaffairs.gov.au' as Host,
    status: 'refused',
    note: 'HTTP 403 for Policai.',
    checkedAt: '2026-10-23',
  },
];

const OVERRIDES: ChunkReuseOverride[] = [
  {
    match: { policyId: 'asic-ai-governance-report' },
    allowVerbatim: true,
    licenceLabel: 'CC BY 4.0 (ASIC class licence)',
    licenceUrl: 'https://www.asic.gov.au/copyright',
    rationale: 'ASIC report class covered under CC BY 4.0.',
    approvedBy: 'l0cka',
    approvedAt: '2026-12-03',
  },
];

describe('chunk licence tiering', () => {
  it('grants verbatim_full to CC-BY-4.0 hosts without NC/ND restrictions', () => {
    const resolved = resolveChunkReproductionTier({
      policyId: 'dta-policy',
      sourceUrl: 'https://www.dta.gov.au/ai-policy',
      siteReuse: SITE_REUSE,
    });
    expect(resolved.tier).toBe('verbatim_full');
    expect(resolved.licenceLabel).toBe('CC BY 4.0');
  });

  it('restricts NC-ND, all_rights_reserved, refused, custom, and unmapped hosts to pinpoint_excerpt', () => {
    const cases = [
      'https://restricted.gov.au/doc',
      'https://closed.gov.au/doc',
      'https://www.asic.gov.au/other-page',
      'https://www.homeaffairs.gov.au/policy',
      'https://unknown.vic.gov.au/guidance',
    ];
    for (const sourceUrl of cases) {
      const resolved = resolveChunkReproductionTier({
        policyId: 'some-policy',
        sourceUrl,
        siteReuse: SITE_REUSE,
      });
      expect(resolved.tier).toBe('pinpoint_excerpt');
    }
  });

  it('honours explicit policy-level overrides for approved custom licences', () => {
    const resolved = resolveChunkReproductionTier({
      policyId: 'asic-ai-governance-report',
      sourceUrl: 'https://www.asic.gov.au/report-798',
      siteReuse: SITE_REUSE,
      overrides: OVERRIDES,
    });
    expect(resolved.tier).toBe('verbatim_full');
    expect(resolved.licenceLabel).toContain('CC BY 4.0');
  });

  it('strips full text and bounds excerpts on pinpoint_excerpt public bundles', () => {
    const longText = 'Australian government agencies must maintain transparent records of automated decision systems. '.repeat(8);
    const bundle: PolicyChunkBundle = {
      schemaVersion: 1,
      policyId: 'closed-policy',
      policyTitle: 'Closed Policy',
      jurisdiction: 'federal',
      policyType: 'guideline',
      legalForce: 'voluntary',
      sourceUrl: 'https://closed.gov.au/doc',
      sourceContentHash: 'a'.repeat(64),
      reproductionTier: 'pinpoint_excerpt',
      licenceLabel: 'All rights reserved',
      generatedAt: '2026-12-03T00:00:00.000Z',
      chunkCount: 1,
      chunks: [
        {
          id: 'closed-policy::s1',
          policyId: 'closed-policy',
          sequence: 0,
          sourceUrl: 'https://closed.gov.au/doc',
          sourceContentHash: 'a'.repeat(64),
          chunkHash: 'b'.repeat(64),
          reproductionTier: 'verbatim_full',
          licenceLabel: 'All rights reserved',
          headingPath: ['Section 1'],
          locator: 'Section 1',
          anchorSlug: 's1',
          clauseKind: 'obligation',
          themes: [],
          excerpt: longText,
          text: longText,
          tokenEstimate: 120,
        },
      ],
    };

    const sanitized = sanitizeBundleForPublic(bundle);
    expect(sanitized.chunks[0].text).toBeUndefined();
    expect(sanitized.chunks[0].reproductionTier).toBe('pinpoint_excerpt');
    expect(sanitized.chunks[0].excerpt.length).toBeLessThanOrEqual(
      MAX_PINPOINT_EXCERPT_CHARS,
    );
    expect(sanitized.chunks[0].excerpt.endsWith('…')).toBe(true);
  });

  it('bounds excerpts cleanly on word boundaries', () => {
    const result = boundPinpointExcerpt('one two three four five six seven', 18);
    expect(result.length).toBeLessThanOrEqual(18);
    expect(result).toBe('one two three…');
  });
});
