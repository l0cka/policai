import { describe, expect, it, vi } from 'vitest';
import { AuthError } from './auth';
import type { AuditCatalog } from './catalog';
import type { DbQuery } from './db';
import {
  buildAuditPackDocument,
  renderAuditPackCsv,
  renderAuditPackHtml,
  renderAuditPackMarkdown,
} from './export-pack';
import {
  createAssessment,
  getOrgAssessmentDetail,
  parseEvidenceLinks,
  updateObligationResponse,
} from './workspace';

const CATALOG: AuditCatalog = {
  catalogVersion: 'a'.repeat(64),
  generatedAt: '2026-12-02T00:00:00.000Z',
  policies: [
    {
      id: 'nsw-sc-gen-23',
      title: 'NSW Supreme Court Practice Note SC Gen 23',
      jurisdiction: 'nsw',
      type: 'practice_note',
      status: 'active',
      themes: ['courts'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      checkedAt: '2026-11-30',
      revisionHash: 'b'.repeat(64),
      sourceContentHash: 'c'.repeat(64),
    },
  ],
  ruleScopes: [
    {
      policyId: 'nsw-sc-gen-23',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['court_user'],
    },
  ],
  obligations: [
    {
      id: 'nsw-sc-gen-23:1',
      policyId: 'nsw-sc-gen-23',
      domain: 'court',
      actor: 'Legal practitioners',
      modality: 'must_not',
      action: 'Use generative AI to draft affidavits',
      conditions: [],
      exceptions: [],
      topics: ['affidavits'],
      source: {
        url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
        contentHash: 'c'.repeat(64),
        locator: 'para 10',
        quote: 'Generative AI must not be used to generate the content of affidavits.',
      },
      reviewedAt: '2026-11-30',
    },
  ],
};

describe('workspace tenant isolation, RBAC, and live exports', () => {
  it('validates evidence URLs and rejects javascript schemes', () => {
    expect(
      parseEvidenceLinks([
        { label: 'Policy PDF', url: 'https://intranet.firm.com.au/ai-policy.pdf' },
      ]),
    ).toEqual([{ label: 'Policy PDF', url: 'https://intranet.firm.com.au/ai-policy.pdf' }]);

    expect(() =>
      parseEvidenceLinks([{ label: 'Bad', url: 'javascript:alert(1)' }]),
    ).toThrow(/http or https/i);
  });

  it('enforces plan assessment limits when creating an assessment', async () => {
    const query: DbQuery = vi.fn(async (sql: string) => {
      if (sql.includes('COUNT(*)')) {
        return { rows: [{ count: '1' }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    });

    await expect(
      createAssessment(query, {
        orgId: 'org-a',
        userId: 'user-a',
        plan: 'free',
        title: 'Second Assessment',
        scope: { packKind: 'court_pack', audiences: [], jurisdictions: [], policyIds: [] },
        catalog: CATALOG,
      }),
    ).rejects.toThrow(/free plan allows up to 1/i);
  });

  it('prevents cross-tenant reads and writes between Org A and Org B and rejects non-UUIDs', async () => {
    const orgA = '11111111-1111-4111-8111-111111111111';
    const orgB = '22222222-2222-4222-8222-222222222222';
    const assessA = '33333333-3333-4333-8333-333333333333';
    const respA = '44444444-4444-4444-8444-444444444444';

    const tenantQuery: DbQuery = vi.fn(async (sql: string, values) => {
      if (sql.includes('FROM assessments a') && values?.[1] !== orgA) {
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('FROM obligation_responses') && values?.[2] !== orgA) {
        return { rows: [], rowCount: 0 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    });

    const malformed = await getOrgAssessmentDetail(tenantQuery, {
      orgId: orgA,
      assessmentId: 'not-a-uuid',
    });
    expect(malformed).toBeNull();
    expect(tenantQuery).not.toHaveBeenCalled();

    const foreignDetail = await getOrgAssessmentDetail(tenantQuery, {
      orgId: orgB,
      assessmentId: assessA,
    });
    expect(foreignDetail).toBeNull();

    const foreignUpdate = await updateObligationResponse(tenantQuery, {
      orgId: orgB,
      assessmentId: assessA,
      responseId: respA,
      actorUserId: '55555555-5555-4555-8555-555555555555',
      actorRole: 'owner',
      patch: { readinessStatus: 'gap_identified' },
    });
    expect(foreignUpdate).toBeNull();
  });

  it('restricts attestation sign-off to auditor+ and logs immutable attestation events', async () => {
    const orgA = '11111111-1111-4111-8111-111111111111';
    const assessA = '33333333-3333-4333-8333-333333333333';
    const respA = '44444444-4444-4444-8444-444444444444';
    const baseRow = {
      id: respA,
      org_id: orgA,
      assessment_id: assessA,
      policy_id: 'nsw-sc-gen-23',
      obligation_id: 'nsw-sc-gen-23:1',
      readiness_status: 'not_assessed',
      owner_name: null,
      control_notes: '',
      evidence_links: [],
      due_date: null,
      pinned_policy_revision_hash: 'b'.repeat(64),
      pinned_source_content_hash: 'c'.repeat(64),
      attested_by: null,
      attested_at: null,
    };

    const queries: string[] = [];
    const query: DbQuery = vi.fn(async (sql: string, values) => {
      queries.push(sql);
      if (sql.includes('FROM obligation_responses')) {
        return { rows: [baseRow], rowCount: 1 } as never;
      }
      if (sql.includes('UPDATE obligation_responses')) {
        return {
          rows: [
            {
              ...baseRow,
              readiness_status: values?.[3],
              owner_name: values?.[4],
              control_notes: values?.[5],
              evidence_links: JSON.parse(String(values?.[6] ?? '[]')),
              due_date: values?.[7],
              attested_by: values?.[8] ? values?.[9] : null,
              attested_at: values?.[8] ? values?.[10] : null,
              updated_at: values?.[10],
            },
          ],
          rowCount: 1,
        } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    });

    await expect(
      updateObligationResponse(query, {
        orgId: orgA,
        assessmentId: assessA,
        responseId: respA,
        actorUserId: '55555555-5555-4555-8555-555555555551',
        actorRole: 'viewer',
        patch: { controlNotes: 'Attempted edit' },
      }),
    ).rejects.toThrow(AuthError);

    await expect(
      updateObligationResponse(query, {
        orgId: orgA,
        assessmentId: assessA,
        responseId: respA,
        actorUserId: '55555555-5555-4555-8555-555555555552',
        actorRole: 'contributor',
        patch: { readinessStatus: 'evidence_recorded' },
      }),
    ).rejects.toThrow(AuthError);

    const attested = await updateObligationResponse(query, {
      orgId: orgA,
      assessmentId: assessA,
      responseId: respA,
      actorUserId: '55555555-5555-4555-8555-555555555553',
      actorRole: 'auditor',
      patch: {
        readinessStatus: 'evidence_recorded',
        ownerName: 'Litigation Partner',
        controlNotes: 'Litigation policy updated and distributed.',
        evidenceLinks: [{ label: 'Memo', url: 'https://dms.firm.com.au/memo-23' }],
        attestationNote: 'Verified against SC Gen 23 para 10',
      },
    });

    expect(attested?.attestationLogged).toBe(true);
    expect(attested?.updated.readinessStatus).toBe('evidence_recorded');
    expect(attested?.updated.attestedBy).toBe('55555555-5555-4555-8555-555555555553');
    expect(queries.some((sql) => sql.includes('INSERT INTO attestation_events'))).toBe(true);
  });

  it('includes live workspace responses in CSV, HTML, and Markdown exports', () => {
    const doc = buildAuditPackDocument({
      catalog: CATALOG,
      scope: { packKind: 'court_pack', audiences: [], jurisdictions: [], policyIds: [] },
      packTitle: 'Harbour Legal Court Audit 2026',
      preparedFor: 'Harbour Legal',
      responsesByObligationId: {
        'nsw-sc-gen-23:1': {
          readinessStatus: 'evidence_recorded',
          ownerName: 'Litigation Partner',
          controlNotes: 'Affidavit checklist enforced.',
          evidenceLinks: [{ label: 'Checklist', url: 'https://dms.firm.com.au/check' }],
          dueDate: '2026-12-20',
          attestedAt: '2026-12-02T00:00:00.000Z',
        },
      },
    });

    expect(renderAuditPackCsv(doc)).toContain('evidence_recorded,Litigation Partner');
    expect(renderAuditPackHtml(doc)).toContain('Affidavit checklist enforced.');
    expect(renderAuditPackMarkdown(doc)).toContain('Status: `evidence_recorded`');
  });
});
