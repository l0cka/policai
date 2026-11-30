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
      themes: ['privacy'],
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

    const parsedJson = JSON.parse(renderAuditPackJson(doc)) as typeof doc;
    expect(parsedJson.catalogVersion).toBe('c'.repeat(64));
    expect(parsedJson.preparedFor).toBe('Acme Legal Pty Ltd');
  });
});
