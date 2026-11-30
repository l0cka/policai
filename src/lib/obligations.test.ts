import { describe, expect, it } from 'vitest';
import { buildPolicy } from '@/test/factories';
import {
  buildAuditCatalog,
  courtRequirementToObligation,
  type InstrumentObligation,
} from '@/lib/obligations';
import type { RuleScope } from '@/lib/rule-finder/scope';
import { validateObligations } from '@/lib/validate/obligations';
import type { CourtRequirement } from '@/types';

const VALID_HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);

function makePolicy(id: string, url: string, contentHash = VALID_HASH) {
  return buildPolicy({
    id,
    sourceUrl: url,
    verification: {
      status: 'verified',
      checkedAt: '2026-11-01T00:00:00.000Z',
      checkedBy: 'Daniel Alkurdi',
      method: 'manual',
      source: {
        url,
        contentHash,
      },
    },
  });
}

describe('obligations and audit catalog', () => {
  it('merges verified court requirements and verified obligations while excluding pending or drifted entries', () => {
    const courtPolicy = makePolicy(
      'court-note-1',
      'https://www.courts.example.gov.au/note.pdf',
      VALID_HASH,
    );
    const privacyPolicy = makePolicy(
      'privacy-act-1',
      'https://www.legislation.gov.au/C2024A00128/asmade/text',
      VALID_HASH,
    );

    const courtReq: CourtRequirement = {
      id: 'court-req-1',
      policyId: 'court-note-1',
      actor: 'lawyers',
      modality: 'must',
      action: 'Verify all citations.',
      conditions: [],
      exceptions: [],
      topics: ['verification'],
      source: {
        url: 'https://www.courts.example.gov.au/note.pdf',
        contentHash: VALID_HASH,
        locator: 'para 4',
        quote: 'Lawyers must verify all citations.',
      },
      extraction: {
        method: 'ai',
        extractedAt: '2026-11-01T00:00:00.000Z',
        extractedBy: 'agent',
      },
      verification: {
        status: 'verified',
        reviewedAt: '2026-11-02T00:00:00.000Z',
        reviewedBy: 'Daniel Alkurdi',
      },
    };

    const verifiedObligation: InstrumentObligation = {
      id: 'priv-1',
      policyId: 'privacy-act-1',
      domain: 'privacy',
      actor: 'APP entity',
      modality: 'must',
      action: 'Disclose automated decisions in APP privacy policy.',
      conditions: [],
      exceptions: [],
      topics: ['privacy'],
      source: {
        url: 'https://www.legislation.gov.au/C2024A00128/asmade/text',
        contentHash: VALID_HASH,
        locator: 'APP 1.7',
        quote: 'The APP privacy policy must contain the information.',
      },
      extraction: {
        method: 'manual',
        extractedAt: '2026-11-01T00:00:00.000Z',
        extractedBy: 'agent',
      },
      verification: {
        status: 'verified',
        reviewedAt: '2026-11-02T00:00:00.000Z',
        reviewedBy: 'Daniel Alkurdi',
      },
    };

    const pendingObligation: InstrumentObligation = {
      ...verifiedObligation,
      id: 'priv-pending',
      verification: { status: 'pending_review' },
    };

    const driftedObligation: InstrumentObligation = {
      ...verifiedObligation,
      id: 'priv-drifted',
      source: { ...verifiedObligation.source, contentHash: OTHER_HASH },
    };

    const ruleScopes: RuleScope[] = [
      {
        policyId: 'privacy-act-1',
        kind: 'rule',
        legalForce: 'binding',
        appliesTo: ['privacy_act_entity'],
        scope: {
          quote: 'Applies to APP entities.',
          pinpoint: 'APP 1.7',
          url: 'https://www.legislation.gov.au/C2024A00128/asmade/text',
        },
        review: {
          status: 'reviewed',
          draftedBy: 'agent',
          draftedAt: '2026-11-01',
          reviewedBy: 'Daniel Alkurdi',
          reviewedAt: '2026-11-02',
        },
      },
      {
        policyId: 'court-note-1',
        kind: 'rule',
        legalForce: 'binding',
        appliesTo: ['court_user'],
        scope: {
          quote: 'Applies to lawyers.',
          pinpoint: 'para 1',
          url: 'https://www.courts.example.gov.au/note.pdf',
        },
        review: {
          status: 'draft',
          draftedBy: 'agent',
          draftedAt: '2026-11-01',
        },
      },
    ];

    expect(courtRequirementToObligation(courtReq).domain).toBe('court');

    const catalogA = buildAuditCatalog({
      policies: [privacyPolicy, courtPolicy],
      ruleScopes,
      courtRequirements: [courtReq],
      obligations: [verifiedObligation, pendingObligation, driftedObligation],
      generatedAt: '2026-11-30T00:00:00.000Z',
    });

    const catalogB = buildAuditCatalog({
      policies: [courtPolicy, privacyPolicy],
      ruleScopes,
      courtRequirements: [courtReq],
      obligations: [verifiedObligation, pendingObligation, driftedObligation],
      generatedAt: '2026-11-30T01:00:00.000Z',
    });

    expect(catalogA.catalogVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(catalogA.catalogVersion).toBe(catalogB.catalogVersion);
    expect(catalogA.policies.map((p) => p.id)).toEqual([
      'court-note-1',
      'privacy-act-1',
    ]);
    expect(catalogA.ruleScopes.map((s) => s.policyId)).toEqual(['privacy-act-1']);
    expect(catalogA.obligations.map((o) => o.id)).toEqual([
      'court-req-1',
      'priv-1',
    ]);
  });

  it('validates obligations against policy records and flags pending review as warnings', () => {
    const policy = makePolicy(
      'privacy-act-1',
      'https://www.legislation.gov.au/C2024A00128/asmade/text',
      VALID_HASH,
    );

    const pendingReport = validateObligations(
      [
        {
          id: 'priv-pending',
          policyId: 'privacy-act-1',
          domain: 'privacy',
          actor: 'APP entity',
          modality: 'must',
          action: 'Disclose automated decisions.',
          conditions: [],
          exceptions: [],
          topics: ['privacy'],
          source: {
            url: 'https://www.legislation.gov.au/C2024A00128/asmade/text',
            contentHash: VALID_HASH,
            locator: 'APP 1.7',
            quote: 'Must disclose automated decisions.',
          },
          extraction: {
            method: 'manual',
            extractedAt: '2026-11-30T00:00:00.000Z',
            extractedBy: 'agent',
          },
          verification: { status: 'pending_review' },
        },
      ],
      [policy],
    );

    expect(pendingReport.errors).toEqual([]);
    expect(pendingReport.warnings).toHaveLength(1);
    expect(pendingReport.warnings[0]).toContain('1 extracted obligations await editorial review');

    const badReport = validateObligations(
      [
        {
          id: 'priv-bad',
          policyId: 'unknown-policy',
          domain: 'privacy',
          actor: 'APP entity',
          modality: 'must',
          action: 'Disclose.',
          conditions: [],
          exceptions: [],
          topics: ['privacy'],
          source: {
            url: 'https://www.legislation.gov.au/C2024A00128/asmade/text',
            contentHash: 'not-a-hash',
            locator: 'APP 1.7',
            quote: 'Quote.',
          },
          extraction: {
            method: 'manual',
            extractedAt: '2026-11-30T00:00:00.000Z',
            extractedBy: 'agent',
          },
          verification: { status: 'verified' },
        },
      ],
      [policy],
    );

    expect(badReport.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('policyId must match a policy record'),
        expect.stringContaining('source contentHash must be SHA-256'),
        expect.stringContaining('reviewedAt is required once decided'),
        expect.stringContaining('reviewedBy is required once decided'),
      ]),
    );
  });
});
