import { describe, expect, it } from 'vitest';
import type { AuditCatalog } from './catalog';
import { parseScopeParams, selectPackScope } from './catalog';
import {
  buildAuditPackDocument,
  NON_LEGAL_ADVICE_NOTICE,
  renderAuditPackCsv,
  renderAuditPackHtml,
  renderAuditPackJson,
  renderAuditPackMarkdown,
} from './export-pack';
import { makeInstrumentObligationId } from './workspace';

const SAMPLE_CATALOG: AuditCatalog = {
  catalogVersion: 'c'.repeat(64),
  generatedAt: '2026-11-30T00:00:00.000Z',
  policies: [
    {
      id: 'court-1',
      title: 'Supreme Court GenAI Practice Note',
      jurisdiction: 'nsw',
      type: 'practice_note',
      status: 'active',
      themes: ['courts-tribunals'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/note.pdf',
      checkedAt: '2026-11-20T00:00:00.000Z',
      revisionHash: 'r'.repeat(64),
      sourceContentHash: 'a'.repeat(64),
    },
    {
      id: 'privacy-1',
      title: 'Privacy Act Automated Decisions',
      jurisdiction: 'federal',
      type: 'legislation',
      status: 'active',
      themes: ['privacy-data'],
      sourceUrl: 'https://www.legislation.gov.au/C2024A00128/asmade/text',
      checkedAt: '2026-11-20T00:00:00.000Z',
      revisionHash: 'p'.repeat(64),
      sourceContentHash: 'b'.repeat(64),
    },
  ],
  ruleScopes: [
    {
      policyId: 'court-1',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['court_user'],
      scope: {
        quote: 'Applies to all proceedings in the Court.',
        pinpoint: 'para 1',
        url: 'https://supremecourt.nsw.gov.au/note.pdf',
      },
    },
    {
      policyId: 'privacy-1',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['privacy_act_entity'],
      scope: {
        quote: 'Applies to APP entities, "including" agencies.',
        pinpoint: 'APP 1.7',
        url: 'https://www.legislation.gov.au/C2024A00128/asmade/text',
      },
    },
  ],
  obligations: [
    {
      id: 'court-1-001',
      policyId: 'court-1',
      domain: 'court',
      actor: 'legal practitioners',
      modality: 'must',
      action: 'Verify all AI-generated citations, authorities, and quotes.',
      conditions: ['Generative AI was used'],
      exceptions: [],
      topics: ['verification'],
      source: {
        url: 'https://supremecourt.nsw.gov.au/note.pdf',
        contentHash: 'a'.repeat(64),
        locator: 'para 12',
        quote: 'Practitioners must verify all "citations" <before> filing.',
      },
      reviewedAt: '2026-11-20T00:00:00.000Z',
    },
  ],
};

describe('catalog selection and multi-format audit pack exporter', () => {
  it('selects court practice notes when pack=court and filters by audience/jurisdiction otherwise', () => {
    const courtParams = parseScopeParams(new URLSearchParams('pack=court'));
    const courtScope = selectPackScope(SAMPLE_CATALOG, courtParams);
    expect(courtScope.policies.map((p) => p.id)).toEqual(['court-1']);
    expect(courtScope.obligations.map((o) => o.id)).toEqual(['court-1-001']);

    const privacyParams = parseScopeParams(
      new URLSearchParams('who=privacy_act_entity&j=vic'),
    );
    const privacyScope = selectPackScope(SAMPLE_CATALOG, privacyParams);
    expect(privacyScope.policies.map((p) => p.id)).toEqual(['privacy-1']);
  });

  it('renders CSV, Markdown, HTML, and JSON with SHA-256 provenance, escaping, and non-legal-advice notice', () => {
    const doc = buildAuditPackDocument({
      catalog: SAMPLE_CATALOG,
      scope: parseScopeParams(new URLSearchParams('pack=court')),
      preparedFor: 'Acme Legal Pty Ltd',
      generatedAt: '2026-11-30T06:00:00.000Z',
    });

    const csv = renderAuditPackCsv(doc);
    expect(csv).toContain('policy_id,instrument_title');
    expect(csv).toContain(
      'readiness_status,owner,control_ref,priority,due_date,remediation_plan,attested_by,attested_at,evidence_notes',
    );
    expect(csv).toContain('"Verify all AI-generated citations, authorities, and quotes."');
    expect(csv).toContain('""citations""');
    expect(csv).toContain('a'.repeat(64));

    const md = renderAuditPackMarkdown(doc);
    expect(md).toContain('# Policai Court AI Readiness Pack');
    expect(md).toContain(NON_LEGAL_ADVICE_NOTICE);
    expect(md).toContain('c'.repeat(64));

    const html = renderAuditPackHtml(doc);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('&lt;before&gt;');
    expect(html).toContain(NON_LEGAL_ADVICE_NOTICE);
    expect(html).toContain('#1b241e');
    expect(html).toContain('#245847');
    expect(html).toContain('@page');
    expect(html).toContain('<svg ');
    expect(html).toMatch(/<svg [^>]*preserveAspectRatio="none"[^>]*width="100%"/);
    expect(html).toContain('tabular-nums');

    const parsedJson = JSON.parse(renderAuditPackJson(doc)) as typeof doc;
    expect(parsedJson.catalogVersion).toBe('c'.repeat(64));
    expect(parsedJson.preparedFor).toBe('Acme Legal Pty Ltd');
  });

  it('supports executive, gaps, and summary views with enriched tracker fields and strict legal-advice boundary', () => {
    const doc = buildAuditPackDocument({
      catalog: SAMPLE_CATALOG,
      scope: { packKind: 'organisation_pack', audiences: [], jurisdictions: [], policyIds: [] },
      packTitle: 'Southern Cross FY2026 AI Readiness',
      preparedFor: 'Southern Cross Pty Ltd',
      generatedAt: '2026-12-02T00:00:00.000Z',
      responsesByObligationId: {
        'court-1-001': {
          readinessStatus: 'evidence_recorded',
          ownerName: 'Head of Litigation',
          controlRef: 'CTRL-AI-001',
          priority: 'medium',
          remediationPlan: '',
          controlNotes: 'Citation verification SOP published.',
          evidenceLinks: [{ label: 'SOP', url: 'https://intranet.example.com.au/sop' }],
          dueDate: null,
          attestedByEmail: 'auditor@example.com.au',
          attestedAt: '2026-12-01T00:00:00.000Z',
        },
        [makeInstrumentObligationId('privacy-1')]: {
          readinessStatus: 'gap_identified',
          ownerName: 'Chief Privacy Officer',
          controlRef: 'CTRL-AI-002',
          priority: 'critical',
          remediationPlan: 'Update privacy notice for automated decisions.',
          controlNotes: 'Draft awaiting approval.',
          evidenceLinks: [],
          dueDate: '2026-11-15',
          attestedByEmail: null,
          attestedAt: null,
        },
      },
      driftEvents: [
        {
          id: 'drift-1',
          policyId: 'court-1',
          previousRevisionHash: 'r'.repeat(64),
          newRevisionHash: 'x'.repeat(64),
          previousSourceHash: 'a'.repeat(64),
          newSourceHash: 'z'.repeat(64),
          affectedObligationCount: 1,
          detectedAt: '2026-12-02T00:00:00.000Z',
          acknowledgedAt: null,
          acknowledgedByEmail: null,
        },
      ],
    });

    const fullCsv = renderAuditPackCsv(doc, { view: 'full', todayDate: '2026-12-02' });
    expect(fullCsv).toContain('CTRL-AI-001');
    expect(fullCsv).toContain('CTRL-AI-002');
    expect(fullCsv).toContain('auditor@example.com.au');
    expect(fullCsv).toContain('Update privacy notice for automated decisions.');

    const gapsCsv = renderAuditPackCsv(doc, { view: 'gaps', todayDate: '2026-12-02' });
    expect(gapsCsv).toContain('CTRL-AI-002');
    expect(gapsCsv).not.toContain('CTRL-AI-001');

    const gapsJson = JSON.parse(
      renderAuditPackJson(doc, { view: 'gaps', todayDate: '2026-12-02' }),
    ) as { view: string; items: { controlRef: string }[] };
    expect(gapsJson.view).toBe('gaps');
    expect(gapsJson.items).toHaveLength(1);
    expect(gapsJson.items[0].controlRef).toBe('CTRL-AI-002');

    const execHtml = renderAuditPackHtml(doc, { view: 'executive', todayDate: '2026-12-02' });
    expect(execHtml).toContain('BOARD EXECUTIVE READINESS REPORT');
    expect(execHtml).toContain('Unacknowledged Primary-Source Drift');
    expect(execHtml).toContain('CTRL-AI-002');

    const gapsHtml = renderAuditPackHtml(doc, { view: 'gaps', todayDate: '2026-12-02' });
    expect(gapsHtml).toContain('GAP &amp; REMEDIATION REGISTER');
    expect(gapsHtml).toContain('OVERDUE');

    const summaryHtml = renderAuditPackHtml(doc, { view: 'summary', todayDate: '2026-12-02' });
    expect(summaryHtml).toContain('BOARD COVERAGE SUMMARY');
    expect(summaryHtml).toContain('Instrument Scope Ledger');

    for (const rendered of [fullCsv, gapsCsv, execHtml, gapsHtml, summaryHtml]) {
      expect(rendered).not.toMatch(/\bNon-Compliant\b|\bCompliant\b/i);
    }
  });

  it('neutralises spreadsheet formulas in user-entered CSV cells', () => {
    const doc = buildAuditPackDocument({
      catalog: SAMPLE_CATALOG,
      scope: { packKind: 'organisation_pack', audiences: [], jurisdictions: [], policyIds: [] },
      preparedFor: 'Southern Cross Pty Ltd',
      generatedAt: '2026-12-02T00:00:00.000Z',
      responsesByObligationId: {
        'court-1-001': {
          readinessStatus: 'gap_identified',
          ownerName: '=HYPERLINK("https://evil.example","Open")',
          controlRef: '@SUM(A1)',
          priority: 'high',
          remediationPlan: '+cmd|calc',
          controlNotes: '-2+3',
          evidenceLinks: [],
          dueDate: null,
          attestedByEmail: null,
          attestedAt: null,
        },
      },
    });

    const rows = renderAuditPackCsv(doc).split('\n');
    const header = rows[0].split(',');
    const row = rows.find((line) => line.startsWith('court-1,') && line.includes('HYPERLINK'));
    expect(row).toBeDefined();
    expect(row).toContain(`"'=HYPERLINK(""https://evil.example"",""Open"")"`);
    expect(row).toContain(",'@SUM(A1),");
    expect(row).toContain(",'+cmd|calc,");
    expect(row).toContain(",'-2+3");
    expect(header).toContain('owner');
    for (const cell of row!.split(',')) {
      expect(cell).not.toMatch(/^[=+\-@\t\r]/);
    }
  });

  it('normalizes legacy where=, guide who= aliases, and sector=/theme= filters in parseScopeParams and selectPackScope', () => {
    const extendedCatalog: AuditCatalog = {
      ...SAMPLE_CATALOG,
      policies: [
        ...SAMPLE_CATALOG.policies,
        {
          id: 'apra-1',
          title: 'APRA Prudential AI Guidance',
          jurisdiction: 'federal',
          type: 'guideline',
          status: 'active',
          themes: ['financial-sector', 'cyber-security'],
          sourceUrl: 'https://www.apra.gov.au/ai',
          revisionHash: 'f'.repeat(64),
          sourceContentHash: 'e'.repeat(64),
        },
        {
          id: 'nsw-gov-1',
          title: 'NSW AI Assessment Framework',
          jurisdiction: 'nsw',
          type: 'framework',
          status: 'active',
          themes: ['public-sector'],
          sourceUrl: 'https://www.digital.nsw.gov.au/ai',
          revisionHash: 'g'.repeat(64),
          sourceContentHash: 'h'.repeat(64),
        },
        {
          id: 'vic-gov-1',
          title: 'VIC Public Sector AI Guidance',
          jurisdiction: 'vic',
          type: 'guideline',
          status: 'active',
          themes: ['public-sector', 'cyber-security'],
          sourceUrl: 'https://ovic.vic.gov.au/ai',
          revisionHash: 'i'.repeat(64),
          sourceContentHash: 'j'.repeat(64),
        },
      ],
      ruleScopes: [
        ...SAMPLE_CATALOG.ruleScopes,
        {
          policyId: 'apra-1',
          kind: 'rule',
          legalForce: 'expectation',
          appliesTo: ['financial_services'],
        },
        {
          policyId: 'nsw-gov-1',
          kind: 'rule',
          legalForce: 'government_mandatory',
          appliesTo: ['state_entity'],
        },
        {
          policyId: 'vic-gov-1',
          kind: 'rule',
          legalForce: 'expectation',
          appliesTo: ['state_entity'],
        },
      ],
    };

    const privateScope = selectPackScope(
      extendedCatalog,
      parseScopeParams(new URLSearchParams('who=private')),
    );
    expect(privateScope.policies.map((p) => p.id)).toEqual(['privacy-1']);

    const financialScope = selectPackScope(
      extendedCatalog,
      parseScopeParams(new URLSearchParams('who=financial')),
    );
    expect(financialScope.policies.map((p) => p.id)).toEqual(['apra-1']);

    const govWhereScope = selectPackScope(
      extendedCatalog,
      parseScopeParams(new URLSearchParams('who=government&where=NSW')),
    );
    expect(govWhereScope.policies.map((p) => p.id)).toEqual(['nsw-gov-1']);

    const combinedJurisdictions = parseScopeParams(
      new URLSearchParams('j=nsw&where=vic,NSW'),
    );
    expect(combinedJurisdictions.jurisdictions).toEqual(['nsw', 'vic']);

    const healthWhoParams = parseScopeParams(new URLSearchParams('who=health'));
    expect(healthWhoParams.audiences).toEqual([]);
    expect(healthWhoParams.themes).toEqual(['cyber-security', 'privacy-data']);
    const healthScope = selectPackScope(extendedCatalog, healthWhoParams);
    expect(healthScope.policies.map((p) => p.id)).toEqual(['privacy-1', 'apra-1', 'vic-gov-1']);

    const sectorCyberScope = selectPackScope(
      extendedCatalog,
      parseScopeParams(new URLSearchParams('sector=health-cyber&j=vic')),
    );
    expect(sectorCyberScope.policies.map((p) => p.id)).toEqual(['privacy-1', 'apra-1', 'vic-gov-1']);

    const directThemeScope = selectPackScope(
      extendedCatalog,
      parseScopeParams(new URLSearchParams('theme=cyber-security&j=nsw')),
    );
    expect(directThemeScope.policies.map((p) => p.id)).toEqual(['apra-1']);
  });

  it('includes AI Systems and Document Review findings summaries across Board Brief HTML, CSV, JSON, and Markdown exports', () => {
    const doc = buildAuditPackDocument({
      catalog: SAMPLE_CATALOG,
      scope: { packKind: 'organisation_pack', audiences: [], jurisdictions: [], policyIds: [] },
      packTitle: 'Harbour Legal FY2026 Readiness',
      preparedFor: 'Harbour Legal Pty Ltd',
      generatedAt: '2026-12-04T00:00:00.000Z',
      responsesByObligationId: {
        'court-1-001': {
          readinessStatus: 'evidence_recorded',
          ownerName: 'Head of Litigation',
          controlRef: 'CTRL-AI-001',
          priority: 'medium',
          remediationPlan: '',
          controlNotes: 'Citation SOP verified.',
          evidenceLinks: [],
          dueDate: null,
          attestedByEmail: 'auditor@harbour.com.au',
          attestedAt: '2026-12-03T00:00:00.000Z',
        },
      },
      aiSystems: [
        {
          id: 'sys-1',
          orgId: 'org-1',
          assessmentId: 'ass-1',
          name: 'Litigation Research Assistant',
          vendor: 'LegalAI Corp',
          modelOrPlatform: 'Private Enterprise LLM',
          deploymentStatus: 'production',
          riskTier: 'high',
          ownerName: 'Head of Litigation',
          ownerEmail: 'litigation@harbour.com.au',
          dataClassification: 'court_restricted',
          usesAdmApp17: true,
          purposeSummary: 'Summarises discovery bundles under partner supervision.',
          linkedObligationIds: ['court-1-001'],
          linkedReviewIds: ['rev-1'],
          lastReviewedAt: '2026-12-02',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-02T00:00:00.000Z',
        },
      ],
      documentReviews: [
        {
          id: 'rev-1',
          orgId: 'org-1',
          assessmentId: 'ass-1',
          documentName: 'Draft Litigation GenAI Policy.pdf',
          documentType: 'internal_policy',
          sourceFormat: 'pdf',
          documentHash: 'd'.repeat(64),
          wordCount: 420,
          paragraphCount: 9,
          searchMode: 'hybrid',
          summaryCounts: {
            total: 1,
            attentionRequired: 1,
            reviewRecommended: 0,
            addressedInDraft: 0,
            open: 0,
            routedToGap: 1,
            dismissedWithNote: 0,
          },
          createdBy: 'u1',
          createdByEmail: 'auditor@harbour.com.au',
          createdAt: '2026-12-03T01:00:00.000Z',
          findings: [
            {
              id: 'find-1',
              orgId: 'org-1',
              reviewId: 'rev-1',
              assessmentId: 'ass-1',
              severity: 'attention_required',
              sourceKind: 'obligation',
              title: 'Verify citations prior to court filing',
              rationale: 'Draft omits mandatory human verification sign-off.',
              matchedExcerpt: 'Staff may draft outlines using GenAI.',
              paragraphNumber: 3,
              policyId: 'court-1',
              policyTitle: 'Supreme Court GenAI Practice Note',
              obligationId: 'court-1-001',
              customRuleId: null,
              sourceQuote: 'Practitioners must verify all citations before filing.',
              sourceLocator: 'para 12',
              sourceUrl: 'https://supremecourt.nsw.gov.au/note.pdf',
              sourceContentHash: 'a'.repeat(64),
              suggestedAction: 'Add explicit human sign-off requirement before court filing.',
              disposition: 'routed_to_gap',
              dispositionNote: 'Tracked in litigation remediation plan.',
              linkedResponseId: null,
              updatedBy: 'u1',
              createdAt: '2026-12-03T01:00:00.000Z',
              updatedAt: '2026-12-03T02:00:00.000Z',
            },
          ],
        },
      ],
    });

    const execHtml = renderAuditPackHtml(doc, { view: 'executive', todayDate: '2026-12-04' });
    expect(execHtml).toContain('AI Systems &amp; Vendor Inventory (1)');
    expect(execHtml).toContain('Litigation Research Assistant');
    expect(execHtml).toContain('APP 1.7 ADM');
    expect(execHtml).toContain('Document Review Findings (1 review)');
    expect(execHtml).toContain('Draft Litigation GenAI Policy.pdf');
    expect(execHtml).toContain('Verify citations prior to court filing');

    const execMd = renderAuditPackMarkdown(doc, { view: 'executive', todayDate: '2026-12-04' });
    expect(execMd).toContain('## AI Systems & Vendor Inventory');
    expect(execMd).toContain('Litigation Research Assistant');
    expect(execMd).toContain('## Document Review Findings');
    expect(execMd).toContain('Draft Litigation GenAI Policy.pdf');

    const fullCsv = renderAuditPackCsv(doc, { view: 'full', todayDate: '2026-12-04' });
    expect(fullCsv).toContain('linked_ai_systems,document_review_findings');
    expect(fullCsv).toContain('AI_SYSTEM,Litigation Research Assistant');
    expect(fullCsv).toContain('DOCUMENT_REVIEW,Draft Litigation GenAI Policy.pdf');

    const execJson = JSON.parse(
      renderAuditPackJson(doc, { view: 'executive', todayDate: '2026-12-04' }),
    ) as {
      aiSystemsSummary: { total: number; admApp17Count: number };
      documentReviewsSummary: { reviewCount: number; attentionRequired: number; routedToGap: number };
    };
    expect(execJson.aiSystemsSummary.total).toBe(1);
    expect(execJson.aiSystemsSummary.admApp17Count).toBe(1);
    expect(execJson.documentReviewsSummary).toMatchObject({
      reviewCount: 1,
      attentionRequired: 1,
      routedToGap: 1,
    });

    for (const rendered of [execHtml, execMd, fullCsv]) {
      expect(rendered).not.toMatch(/\bNon-Compliant\b|\bCompliant\b/i);
    }
  });
});
