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
  bulkUpdateObligationResponses,
  createAssessment,
  getOrgAssessmentDetail,
  getResponseAttestationHistory,
  isAcknowledgedDriftNextStatus,
  listOrgAssessments,
  makeInstrumentObligationId,
  parseEvidenceLinks,
  updateAssessmentMeta,
  updateObligationResponse,
  PLAN_ASSESSMENT_LIMITS,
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
      themes: ['courts-tribunals'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      checkedAt: '2026-11-30',
      revisionHash: 'b'.repeat(64),
      sourceContentHash: 'c'.repeat(64),
    },
    {
      id: 'privacy-act-1988',
      title: 'Privacy Act 1988 (Cth)',
      jurisdiction: 'federal',
      type: 'legislation',
      status: 'active',
      themes: ['privacy-data'],
      sourceUrl: 'https://www.legislation.gov.au/C2004A03712',
      checkedAt: '2026-11-30',
      revisionHash: 'd'.repeat(64),
      sourceContentHash: 'e'.repeat(64),
    },
  ],
  ruleScopes: [
    {
      policyId: 'nsw-sc-gen-23',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['court_user'],
    },
    {
      policyId: 'privacy-act-1988',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['privacy_act_entity'],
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

describe('workspace tenant isolation, RBAC, enterprise tracker mutations, and live exports', () => {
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
    ).rejects.toThrow(/free plan allows up to 1 active assessment\./i);

    await expect(
      createAssessment(query, {
        orgId: 'org-a',
        userId: 'user-a',
        plan: 'team',
        planStatus: 'past_due',
        title: 'Unpaid Second Assessment',
        scope: { packKind: 'court_pack', audiences: [], jurisdictions: [], policyIds: [] },
        catalog: CATALOG,
      }),
    ).rejects.toThrow(/free plan allows up to 1 active assessment\./i);
  });

  it.each([
    ['practitioner', 5],
    ['team', 25],
  ] as const)('stops a %s workspace at %i active assessments', async (plan, limit) => {
    const query: DbQuery = vi.fn(async (sql: string) => {
      if (sql.includes('COUNT(*)')) {
        return { rows: [{ count: String(limit) }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    });

    await expect(
      createAssessment(query, {
        orgId: 'org-a',
        userId: 'user-a',
        plan,
        title: 'One more assessment',
        scope: { packKind: 'court_pack', audiences: [], jurisdictions: [], policyIds: [] },
        catalog: CATALOG,
      }),
    ).rejects.toThrow(new RegExp(`${plan} plan allows up to ${limit} active assessments`, 'i'));
    expect(PLAN_ASSESSMENT_LIMITS.enterprise).toBeNull();
  });

  it('seeds granular obligations and instrument-level fallback rows for policies with zero obligations', async () => {
    const insertedResponses: unknown[][] = [];
    const query: DbQuery = vi.fn(async (sql: string, values) => {
      if (sql.includes('INSERT INTO assessments')) {
        return { rows: [{ id: '33333333-3333-4333-8333-333333333333' }], rowCount: 1 } as never;
      }
      if (sql.includes('INSERT INTO obligation_responses')) {
        insertedResponses.push([...(values ?? [])]);
      }
      return { rows: [], rowCount: 1 } as never;
    });

    const created = await createAssessment(query, {
      orgId: '11111111-1111-4111-8111-111111111111',
      userId: '55555555-5555-4555-8555-555555555555',
      plan: 'team',
      title: 'Enterprise AI Governance Scope',
      scope: { packKind: 'organisation_pack', audiences: [], jurisdictions: [], policyIds: [] },
      catalog: CATALOG,
    });

    expect(created.policyCount).toBe(2);
    expect(created.obligationCount).toBe(2);
    expect(insertedResponses).toHaveLength(2);
    expect(insertedResponses[0][3]).toBe('nsw-sc-gen-23:1');
    expect(insertedResponses[1][2]).toBe('privacy-act-1988');
    expect(insertedResponses[1][3]).toBe(makeInstrumentObligationId('privacy-act-1988'));
    expect(insertedResponses[1][4]).toBe('d'.repeat(64));
    expect(insertedResponses[1][5]).toBe('e'.repeat(64));
  });

  it('returns overdueGaps and unacknowledgedDrifts counts in listOrgAssessments', async () => {
    const query: DbQuery = vi.fn(async (sql: string) => {
      expect(sql).toContain('overdue_gaps');
      expect(sql).toContain('unacknowledged_drifts');
      return {
        rows: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            org_id: '11111111-1111-4111-8111-111111111111',
            title: 'FY2026 Governance',
            matter_or_system_ref: 'AI-2026',
            audiences: [],
            jurisdictions: ['nsw'],
            selected_policy_ids: ['nsw-sc-gen-23'],
            catalog_version: 'a'.repeat(64),
            status: 'active',
            created_at: '2026-12-01T00:00:00.000Z',
            updated_at: '2026-12-02T00:00:00.000Z',
            total: '5',
            evidence_recorded: '2',
            gap_identified: '1',
            not_applicable_documented: '0',
            drift_review_required: '1',
            not_assessed: '1',
            overdue_gaps: '2',
            unacknowledged_drifts: '1',
          },
        ],
        rowCount: 1,
      } as never;
    });

    const list = await listOrgAssessments(query, '11111111-1111-4111-8111-111111111111');
    expect(list[0].counts.overdueGaps).toBe(2);
    expect(list[0].counts.unacknowledgedDrifts).toBe(1);
  });

  it('loads assessment detail with attestations limit 200, acknowledgedByEmail, and tracker columns', async () => {
    const orgA = '11111111-1111-4111-8111-111111111111';
    const assessA = '33333333-3333-4333-8333-333333333333';
    const executedSql: string[] = [];

    const query: DbQuery = vi.fn(async (sql: string) => {
      executedSql.push(sql);
      if (sql.includes('FROM assessments a')) {
        return {
          rows: [
            {
              id: assessA,
              org_id: orgA,
              title: 'Enterprise Tracker',
              matter_or_system_ref: 'REF-1',
              audiences: [],
              jurisdictions: [],
              selected_policy_ids: ['nsw-sc-gen-23'],
              catalog_version: CATALOG.catalogVersion,
              status: 'active',
              created_at: '2026-12-01T00:00:00.000Z',
              updated_at: '2026-12-02T00:00:00.000Z',
              payload: CATALOG,
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM obligation_responses r')) {
        return {
          rows: [
            {
              id: '44444444-4444-4444-8444-444444444444',
              org_id: orgA,
              assessment_id: assessA,
              policy_id: 'nsw-sc-gen-23',
              obligation_id: 'nsw-sc-gen-23:1',
              readiness_status: 'gap_identified',
              control_ref: 'CTRL-AI-001',
              priority: 'critical',
              remediation_plan: 'Issue litigation protocol update',
              owner_name: 'General Counsel',
              control_notes: 'Draft in review',
              evidence_links: [],
              due_date: '2026-11-20',
              pinned_policy_revision_hash: 'b'.repeat(64),
              pinned_source_content_hash: 'c'.repeat(64),
              attested_by: null,
              attested_by_email: null,
              attested_at: null,
              updated_at: '2026-12-02T00:00:00.000Z',
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM attestation_events e')) {
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('FROM drift_events d')) {
        return {
          rows: [
            {
              id: '66666666-6666-4666-8666-666666666666',
              policy_id: 'nsw-sc-gen-23',
              previous_revision_hash: 'b'.repeat(64),
              new_revision_hash: 'z'.repeat(64),
              previous_source_hash: 'c'.repeat(64),
              new_source_hash: 'y'.repeat(64),
              affected_obligation_count: 1,
              detected_at: '2026-12-01T00:00:00.000Z',
              acknowledged_at: '2026-12-02T00:00:00.000Z',
              acknowledged_by_email: 'auditor@firm.com.au',
            },
          ],
          rowCount: 1,
        } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    });

    const detail = await getOrgAssessmentDetail(query, {
      orgId: orgA,
      assessmentId: assessA,
      todayDate: '2026-12-02',
    });

    expect(detail).not.toBeNull();
    expect(executedSql.some((sql) => sql.includes('FROM attestation_events') && sql.includes('LIMIT 200'))).toBe(true);
    expect(detail?.responses[0].controlRef).toBe('CTRL-AI-001');
    expect(detail?.responses[0].priority).toBe('critical');
    expect(detail?.responses[0].remediationPlan).toBe('Issue litigation protocol update');
    expect(detail?.driftEvents[0].acknowledgedByEmail).toBe('auditor@firm.com.au');
    expect(detail?.assessment.counts.overdueGaps).toBe(1);
    expect(detail?.assessment.counts.unacknowledgedDrifts).toBe(0);
  });

  it('prevents cross-tenant reads and writes between Org A and Org B and rejects non-UUIDs', async () => {
    const orgA = '11111111-1111-4111-8111-111111111111';
    const orgB = '22222222-2222-4222-8222-222222222222';
    const assessA = '33333333-3333-4333-8333-333333333333';
    const respA = '44444444-4444-4444-8444-444444444444';

    const tenantQuery: DbQuery = vi.fn(async (sql: string, values) => {
      if (sql.includes('FROM assessments') && values?.[1] !== orgA) {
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

    const foreignMeta = await updateAssessmentMeta(tenantQuery, {
      orgId: orgB,
      assessmentId: assessA,
      actorRole: 'auditor',
      patch: { title: 'Hijacked' },
    });
    expect(foreignMeta).toBeNull();

    const foreignHistory = await getResponseAttestationHistory(tenantQuery, {
      orgId: orgB,
      assessmentId: assessA,
      responseId: respA,
      actorRole: 'viewer',
    });
    expect(foreignHistory).toBeNull();
  });

  it('restricts attestation sign-off to auditor+, validates tracker fields, and returns attestedByEmail and attestationEvent', async () => {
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
      control_ref: null,
      priority: 'medium',
      remediation_plan: '',
      owner_name: null,
      control_notes: '',
      evidence_links: [],
      due_date: null,
      pinned_policy_revision_hash: 'b'.repeat(64),
      pinned_source_content_hash: 'c'.repeat(64),
      attested_by: null,
      attested_by_email: null,
      attested_at: null,
      updated_at: '2026-12-01T00:00:00.000Z',
    };

    const queries: string[] = [];
    const query: DbQuery = vi.fn(async (sql: string, values) => {
      queries.push(sql);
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
              control_ref: values?.[8],
              priority: values?.[9],
              remediation_plan: values?.[10],
              attested_by: values?.[11] ? values?.[12] : null,
              attested_by_email: values?.[11] ? 'auditor@firm.com.au' : null,
              attested_at: values?.[11] ? values?.[13] : null,
              updated_at: values?.[13],
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('INSERT INTO attestation_events')) {
        return {
          rows: [
            {
              id: '77777777-7777-4777-8777-777777777777',
              response_id: values?.[1],
              actor_email: 'auditor@firm.com.au',
              previous_status: values?.[3],
              new_status: values?.[4],
              note: values?.[5],
              source_content_hash: values?.[6],
              created_at: '2026-12-02T01:00:00.000Z',
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM obligation_responses')) {
        return { rows: [baseRow], rowCount: 1 } as never;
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

    await expect(
      updateObligationResponse(query, {
        orgId: orgA,
        assessmentId: assessA,
        responseId: respA,
        actorUserId: '55555555-5555-4555-8555-555555555552',
        actorRole: 'contributor',
        patch: { controlRef: 'X'.repeat(81) },
      }),
    ).rejects.toThrow(/80 characters/i);

    await expect(
      updateObligationResponse(query, {
        orgId: orgA,
        assessmentId: assessA,
        responseId: respA,
        actorUserId: '55555555-5555-4555-8555-555555555552',
        actorRole: 'contributor',
        patch: { remediationPlan: 'P'.repeat(2001) },
      }),
    ).rejects.toThrow(/2000 characters/i);

    const attested = await updateObligationResponse(query, {
      orgId: orgA,
      assessmentId: assessA,
      responseId: respA,
      actorUserId: '55555555-5555-4555-8555-555555555553',
      actorEmail: 'auditor@firm.com.au',
      actorRole: 'auditor',
      patch: {
        readinessStatus: 'evidence_recorded',
        controlRef: 'CTRL-LIT-010',
        priority: 'high',
        remediationPlan: 'Annual partner review scheduled.',
        ownerName: 'Litigation Partner',
        controlNotes: 'Litigation policy updated and distributed.',
        evidenceLinks: [{ label: 'Memo', url: 'https://dms.firm.com.au/memo-23' }],
        attestationNote: 'Verified against SC Gen 23 para 10',
      },
    });

    expect(attested?.attestationLogged).toBe(true);
    expect(attested?.updated.readinessStatus).toBe('evidence_recorded');
    expect(attested?.updated.controlRef).toBe('CTRL-LIT-010');
    expect(attested?.updated.priority).toBe('high');
    expect(attested?.updated.remediationPlan).toBe('Annual partner review scheduled.');
    expect(attested?.updated.attestedBy).toBe('55555555-5555-4555-8555-555555555553');
    expect(attested?.updated.attestedByEmail).toBe('auditor@firm.com.au');
    expect(attested?.attestationEvent).toEqual({
      id: '77777777-7777-4777-8777-777777777777',
      responseId: respA,
      obligationId: 'nsw-sc-gen-23:1',
      policyId: 'nsw-sc-gen-23',
      actorEmail: 'auditor@firm.com.au',
      previousStatus: 'not_assessed',
      newStatus: 'evidence_recorded',
      note: 'Verified against SC Gen 23 para 10',
      sourceContentHash: 'c'.repeat(64),
      createdAt: '2026-12-02T01:00:00.000Z',
    });
    expect(queries.some((sql) => sql.includes('INSERT INTO attestation_events'))).toBe(true);
  });

  it('enforces auditor+ on updateAssessmentMeta and updates title, ref, and status', async () => {
    const orgA = '11111111-1111-4111-8111-111111111111';
    const assessA = '33333333-3333-4333-8333-333333333333';
    const query: DbQuery = vi.fn(async (sql: string, values) => {
      if (sql.includes('SELECT id, title')) {
        return {
          rows: [{ id: assessA, title: 'Old Title', matter_or_system_ref: null, status: 'active' }],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('UPDATE assessments')) {
        return {
          rows: [
            {
              id: assessA,
              title: values?.[2],
              matter_or_system_ref: values?.[3],
              status: values?.[4],
              updated_at: values?.[5],
            },
          ],
          rowCount: 1,
        } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    });

    await expect(
      updateAssessmentMeta(query, {
        orgId: orgA,
        assessmentId: assessA,
        actorRole: 'contributor',
        patch: { status: 'archived' },
      }),
    ).rejects.toThrow(AuthError);

    const updated = await updateAssessmentMeta(query, {
      orgId: orgA,
      assessmentId: assessA,
      actorRole: 'auditor',
      patch: { title: 'FY2026 Archived Audit', matterOrSystemRef: 'SYS-99', status: 'archived' },
    });

    expect(updated).toMatchObject({
      id: assessA,
      title: 'FY2026 Archived Audit',
      matterOrSystemRef: 'SYS-99',
      status: 'archived',
    });
  });

  it('enforces bulk update guards: contributor+, rejects readinessStatus, caps at 100 UUIDs', async () => {
    const orgA = '11111111-1111-4111-8111-111111111111';
    const assessA = '33333333-3333-4333-8333-333333333333';
    const resp1 = '44444444-4444-4444-8444-444444444441';
    const resp2 = '44444444-4444-4444-8444-444444444442';

    const query: DbQuery = vi.fn(async (sql: string) => {
      if (sql.includes('UPDATE obligation_responses')) {
        return {
          rows: [
            {
              id: resp1,
              org_id: orgA,
              assessment_id: assessA,
              policy_id: 'nsw-sc-gen-23',
              obligation_id: 'nsw-sc-gen-23:1',
              readiness_status: 'gap_identified',
              control_ref: 'CTRL-BULK',
              priority: 'high',
              remediation_plan: '',
              owner_name: 'CISO',
              control_notes: '',
              evidence_links: [],
              due_date: '2026-12-31',
              pinned_policy_revision_hash: 'b'.repeat(64),
              pinned_source_content_hash: 'c'.repeat(64),
              attested_by: null,
              attested_by_email: null,
              attested_at: null,
              updated_at: '2026-12-02T00:00:00.000Z',
            },
          ],
          rowCount: 1,
        } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    });

    await expect(
      bulkUpdateObligationResponses(query, {
        orgId: orgA,
        assessmentId: assessA,
        actorRole: 'viewer',
        responseIds: [resp1],
        patch: { ownerName: 'CISO' },
      }),
    ).rejects.toThrow(AuthError);

    await expect(
      bulkUpdateObligationResponses(query, {
        orgId: orgA,
        assessmentId: assessA,
        actorRole: 'auditor',
        responseIds: [resp1],
        patch: { readinessStatus: 'evidence_recorded', ownerName: 'CISO' },
      }),
    ).rejects.toThrow(/readinessStatus/i);

    const tooMany = Array.from(
      { length: 101 },
      (_, idx) => `44444444-4444-4444-8444-${String(idx).padStart(12, '0')}`,
    );
    await expect(
      bulkUpdateObligationResponses(query, {
        orgId: orgA,
        assessmentId: assessA,
        actorRole: 'contributor',
        responseIds: tooMany,
        patch: { priority: 'high' },
      }),
    ).rejects.toThrow(/100/);

    const bulkResult = await bulkUpdateObligationResponses(query, {
      orgId: orgA,
      assessmentId: assessA,
      actorRole: 'contributor',
      responseIds: [resp1, resp2],
      patch: {
        ownerName: 'CISO',
        dueDate: '2026-12-31',
        priority: 'high',
        controlRef: 'CTRL-BULK',
      },
    });
    expect(bulkResult.updatedCount).toBe(1);
    expect(bulkResult.updated[0].ownerName).toBe('CISO');
    expect(bulkResult.updated[0].priority).toBe('high');
    expect(bulkResult.updated[0].controlRef).toBe('CTRL-BULK');
  });

  it('validates allowed nextStatus values when acknowledging drift events', () => {
    expect(isAcknowledgedDriftNextStatus('evidence_recorded')).toBe(true);
    expect(isAcknowledgedDriftNextStatus('gap_identified')).toBe(true);
    expect(isAcknowledgedDriftNextStatus('not_assessed')).toBe(true);
    expect(isAcknowledgedDriftNextStatus('not_applicable_documented')).toBe(true);
    expect(isAcknowledgedDriftNextStatus('drift_review_required')).toBe(false);
    expect(isAcknowledgedDriftNextStatus('compliant')).toBe(false);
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
          controlRef: 'CTRL-010',
          priority: 'high',
          remediationPlan: 'Review quarterly',
          controlNotes: 'Affidavit checklist enforced.',
          evidenceLinks: [{ label: 'Checklist', url: 'https://dms.firm.com.au/check' }],
          dueDate: '2026-12-20',
          attestedByEmail: 'auditor@harbourlegal.com.au',
          attestedAt: '2026-12-02T00:00:00.000Z',
        },
      },
    });

    expect(renderAuditPackCsv(doc)).toContain('evidence_recorded,Litigation Partner');
    expect(renderAuditPackHtml(doc)).toContain('Affidavit checklist enforced.');
    expect(renderAuditPackMarkdown(doc)).toContain('Status: `evidence_recorded`');
  });
});
