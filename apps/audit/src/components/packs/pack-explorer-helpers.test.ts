import { describe, expect, it } from 'vitest';
import type { AuditCatalog } from '@/lib/catalog';
import {
  buildPackInstrumentRows,
  buildPackTrackerRows,
  collectAvailableFacets,
  computeDaysRemaining,
  computePackCoverage,
  evaluateScopePreview,
  filterPackInstrumentRows,
  filterPackObligationRows,
  formatAuditDate,
  getModalityTone,
  selectSampleObligations,
  toggleListValue,
} from './pack-explorer-helpers';

const TEST_CATALOG: AuditCatalog = {
  catalogVersion: '1'.repeat(64),
  generatedAt: '2026-12-01T00:00:00.000Z',
  policies: [
    {
      id: 'nsw-sc-gen-23',
      title: 'NSW Supreme Court Practice Note SC Gen 23',
      jurisdiction: 'nsw',
      type: 'practice_note',
      status: 'active',
      themes: ['courts-tribunals', 'generative-ai'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      revisionHash: 'a'.repeat(64),
      sourceContentHash: 'b'.repeat(64),
    },
    {
      id: 'vic-sc-gen-ai',
      title: 'Supreme Court of Victoria Guidelines for Litigants Using AI',
      jurisdiction: 'vic',
      type: 'practice_note',
      status: 'active',
      themes: ['courts-tribunals', 'transparency-disclosure'],
      sourceUrl: 'https://supremecourt.vic.gov.au/ai-guidelines',
      revisionHash: 'c'.repeat(64),
      sourceContentHash: 'd'.repeat(64),
    },
    {
      id: 'fed-privacy-act',
      title: 'Privacy Act 1988 (Cth) — OAIC AI Guidance',
      jurisdiction: 'federal',
      type: 'guidance',
      status: 'active',
      themes: ['privacy-data', 'ai-governance'],
      sourceUrl: 'https://oaic.gov.au/ai-guidance',
      revisionHash: 'e'.repeat(64),
      sourceContentHash: 'f'.repeat(64),
    },
    {
      id: 'qld-gov-ai',
      title: 'Queensland Government AI Governance Policy',
      jurisdiction: 'qld',
      type: 'policy',
      status: 'active',
      themes: ['public-sector', 'ai-governance'],
      sourceUrl: 'https://qld.gov.au/ai-policy',
      revisionHash: '2'.repeat(64),
      sourceContentHash: '3'.repeat(64),
    },
  ],
  ruleScopes: [
    {
      policyId: 'nsw-sc-gen-23',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['court_user'],
      scope: {
        quote: 'This Practice Note applies to all proceedings in the Supreme Court of NSW.',
        pinpoint: 'para 2',
        url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      },
    },
    {
      policyId: 'vic-sc-gen-ai',
      kind: 'rule',
      legalForce: 'expectation',
      appliesTo: ['court_user'],
      scope: {
        quote: 'Parties must disclose use of generative AI in written submissions.',
        pinpoint: 's 4',
        url: 'https://supremecourt.vic.gov.au/ai-guidelines',
      },
    },
    {
      policyId: 'fed-privacy-act',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['privacy_act_entity', 'any_organisation'],
      scope: {
        quote: 'APP entities must take reasonable steps when deploying AI on personal information.',
        pinpoint: 'APP 1.2',
        url: 'https://oaic.gov.au/ai-guidance',
      },
    },
    {
      policyId: 'qld-gov-ai',
      kind: 'rule',
      legalForce: 'government_mandatory',
      appliesTo: ['state_entity'],
      scope: {
        quote: 'Queensland government agencies must maintain an AI register.',
        pinpoint: 'cl 5.1',
        url: 'https://qld.gov.au/ai-policy',
      },
    },
  ],
  obligations: [
    {
      id: 'ob-nsw-1',
      policyId: 'nsw-sc-gen-23',
      domain: 'courts',
      actor: 'Legal practitioners',
      modality: 'prohibited',
      action: 'Must not enter suppressed or confidential material into public Gen AI tools',
      conditions: ['When material is subject to a non-publication order'],
      exceptions: ['Enterprise closed-loop tools with zero retention'],
      topics: ['confidentiality', 'affidavits'],
      source: {
        url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
        contentHash: '9'.repeat(64),
        locator: 'para 10(a)',
        quote: 'Gen AI must not be used to generate the content of affidavits or witness statements.',
      },
    },
    {
      id: 'ob-nsw-2',
      policyId: 'nsw-sc-gen-23',
      domain: 'courts',
      actor: 'Legal practitioners',
      modality: 'must',
      action: 'Verify all citations and legal authorities generated with AI assistance',
      conditions: ['Prior to filing submissions'],
      exceptions: [],
      topics: ['verification', 'citations'],
      source: {
        url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
        contentHash: '8'.repeat(64),
        locator: 'para 16',
        quote: 'All citations must be independently verified against authoritative law reports.',
      },
    },
    {
      id: 'ob-vic-1',
      policyId: 'vic-sc-gen-ai',
      domain: 'courts',
      actor: 'Parties and practitioners',
      modality: 'should',
      action: 'Disclose AI assistance to the Court and opposing parties',
      conditions: ['Where AI materially assisted drafting'],
      exceptions: ['Basic spelling or grammar checking'],
      topics: ['disclosure'],
      source: {
        url: 'https://supremecourt.vic.gov.au/ai-guidelines',
        contentHash: '7'.repeat(64),
        locator: 'para 6',
        quote: 'Disclosure should specify the tool used and the extent of human review.',
      },
    },
  ],
};

describe('pack-explorer-helpers', () => {
  it('computes pack coverage with consistent jurisdiction policy and obligation counts', () => {
    const preview = evaluateScopePreview(TEST_CATALOG, {
      packKind: 'organisation_pack',
      audiences: [],
      jurisdictions: [],
      policyIds: [],
    });

    expect(preview.coverage.policyCount).toBe(4);
    expect(preview.coverage.obligationCount).toBe(3);
    expect(preview.coverage.instrumentFallbackCount).toBe(2);
    expect(preview.coverage.jurisdictionCount).toBe(4);
    expect(preview.coverage.courtCount).toBe(2);
    expect(preview.coverage.byJurisdiction.nsw.policyCount).toBe(1);
    expect(preview.coverage.byJurisdiction.nsw.obligationCount).toBe(2);
    expect(preview.coverage.byJurisdiction.nsw.total).toBe(2);
    expect(preview.coverage.byJurisdiction.federal.policyCount).toBe(1);
    expect(preview.coverage.byJurisdiction.federal.obligationCount).toBe(0);
    expect(preview.coverage.byJurisdiction.federal.total).toBe(0);
  });

  it('filters court packs to practice notes only', () => {
    const preview = evaluateScopePreview(TEST_CATALOG, {
      packKind: 'court_pack',
      audiences: [],
      jurisdictions: [],
      policyIds: [],
    });

    expect(preview.policies.map((p) => p.id)).toEqual(['nsw-sc-gen-23', 'vic-sc-gen-ai']);
    expect(preview.coverage.obligationCount).toBe(3);
    expect(preview.coverage.courtCount).toBe(2);
  });

  it('filters structured obligation rows by multi-token search across quote, conditions, exceptions, and locator', () => {
    const scopesByPolicyId = Object.fromEntries(
      TEST_CATALOG.ruleScopes.map((scope) => [scope.policyId, scope]),
    );
    const rows = buildPackTrackerRows({
      policies: TEST_CATALOG.policies,
      scopesByPolicyId,
      obligations: TEST_CATALOG.obligations,
    });

    expect(
      filterPackObligationRows(rows, {
        query: 'affidavits closed-loop',
        jurisdiction: null,
        legalForce: null,
        modality: null,
        theme: null,
      }).map((row) => row.obligationId),
    ).toEqual(['ob-nsw-1']);

    expect(
      filterPackObligationRows(rows, {
        query: 'para 16',
        jurisdiction: 'nsw',
        legalForce: 'binding',
        modality: 'must',
        theme: 'courts-tribunals',
      }).map((row) => row.obligationId),
    ).toEqual(['ob-nsw-2']);

    expect(
      filterPackObligationRows(rows, {
        query: 'grammar',
        jurisdiction: 'vic',
        legalForce: null,
        modality: null,
        theme: null,
      }).map((row) => row.obligationId),
    ).toEqual(['ob-vic-1']);
  });

  it('filters all instruments in scope by search, jurisdiction, legal force, modality, and theme', () => {
    const scopesByPolicyId = Object.fromEntries(
      TEST_CATALOG.ruleScopes.map((scope) => [scope.policyId, scope]),
    );
    const instruments = buildPackInstrumentRows({
      policies: TEST_CATALOG.policies,
      scopesByPolicyId,
      obligations: TEST_CATALOG.obligations,
    });

    expect(instruments.map((row) => row.policy.id)).toEqual([
      'fed-privacy-act',
      'nsw-sc-gen-23',
      'vic-sc-gen-ai',
      'qld-gov-ai',
    ]);

    expect(
      filterPackInstrumentRows(instruments, {
        query: 'APP 1.2',
        jurisdiction: null,
        legalForce: null,
        modality: null,
        theme: null,
      }).map((row) => row.policy.id),
    ).toEqual(['fed-privacy-act']);

    expect(
      filterPackInstrumentRows(instruments, {
        query: '',
        jurisdiction: null,
        legalForce: null,
        modality: 'prohibited',
        theme: null,
      }).map((row) => row.policy.id),
    ).toEqual(['nsw-sc-gen-23']);

    expect(
      filterPackInstrumentRows(instruments, {
        query: '',
        jurisdiction: 'qld',
        legalForce: 'government_mandatory',
        modality: null,
        theme: 'public-sector',
      }).map((row) => row.policy.id),
    ).toEqual(['qld-gov-ai']);
  });

  it('collects available facets and picks diverse sample obligations', () => {
    const scopesByPolicyId = Object.fromEntries(
      TEST_CATALOG.ruleScopes.map((scope) => [scope.policyId, scope]),
    );
    const rows = buildPackTrackerRows({
      policies: TEST_CATALOG.policies,
      scopesByPolicyId,
      obligations: TEST_CATALOG.obligations,
    });
    const instruments = buildPackInstrumentRows({
      policies: TEST_CATALOG.policies,
      scopesByPolicyId,
      obligations: TEST_CATALOG.obligations,
    });

    const facets = collectAvailableFacets(rows, instruments);
    expect(facets.jurisdictions.map((f) => f.key)).toEqual(['federal', 'nsw', 'vic', 'qld']);
    expect(facets.modalities.map((f) => f.key)).toEqual(['prohibited', 'must', 'should']);
    expect(facets.legalForces.map((f) => f.key)).toEqual([
      'binding',
      'government_mandatory',
      'expectation',
    ]);

    const samples = selectSampleObligations(rows, 2);
    expect(samples.map((row) => row.policyId)).toEqual(['nsw-sc-gen-23', 'vic-sc-gen-ai']);
  });

  it('computes coverage accurately for instrument-only scopes without structured obligations', () => {
    const coverage = computePackCoverage({
      policies: TEST_CATALOG.policies.slice(2),
      scopesByPolicyId: Object.fromEntries(
        TEST_CATALOG.ruleScopes.map((scope) => [scope.policyId, scope]),
      ),
      obligations: [],
    });

    expect(coverage.policyCount).toBe(2);
    expect(coverage.obligationCount).toBe(0);
    expect(coverage.instrumentFallbackCount).toBe(2);
    expect(coverage.jurisdictionCount).toBe(2);
    expect(coverage.byJurisdiction.federal.policyCount).toBe(1);
    expect(coverage.byJurisdiction.qld.policyCount).toBe(1);
  });

  it('handles utility helpers for dates, expiry countdown, list toggles, and modality tones', () => {
    expect(formatAuditDate('2026-12-01T00:00:00.000Z')).toContain('2026');
    expect(
      computeDaysRemaining('2027-03-01T00:00:00.000Z', Date.parse('2026-12-01T00:00:00.000Z')),
    ).toBe(90);
    expect(
      computeDaysRemaining('2026-11-30T00:00:00.000Z', Date.parse('2026-12-01T00:00:00.000Z')),
    ).toBe(0);
    expect(toggleListValue(['nsw', 'vic'], 'vic')).toEqual(['nsw']);
    expect(toggleListValue(['nsw'], 'qld')).toEqual(['nsw', 'qld']);
    expect(getModalityTone('prohibited')).toBe('strict');
    expect(getModalityTone('should')).toBe('advisory');
    expect(getModalityTone('may')).toBe('neutral');
  });
});
