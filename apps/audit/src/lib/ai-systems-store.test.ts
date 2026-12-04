import { describe, expect, it } from 'vitest';
import {
  countImpactedAiSystemsForOrgDrift,
  createAiSystem,
  deleteAiSystem,
  listAssessmentAiSystems,
  listOrgAiSystemsSummary,
  updateAiSystem,
} from './ai-systems-store';
import {
  computeSystemDriftImpacts,
  summarizeAiSystems,
} from './ai-systems-types';
import { AuthError } from './auth';
import type { DbQuery } from './db';
import { buildDemoAiSystems } from './demo-ai-systems-fixture';
import { buildDemoAssessmentDetail } from './demo-workspace';
import { ConflictError, ValidationError } from './errors';

const ORG = '11111111-1111-4111-8111-111111111111';
const ASSESSMENT = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const SYSTEM_ID = '44444444-4444-4444-8444-444444444444';
const REVIEW_ID = '55555555-5555-4555-8555-555555555555';

describe('ai-systems-types drift impact and demo fixture', () => {
  it('computes open drift impacts and summary metrics without counting acknowledged drifts', () => {
    const systems = [
      {
        id: 'sys-1',
        deploymentStatus: 'production' as const,
        riskTier: 'high' as const,
        usesAdmApp17: false,
        linkedObligationIds: ['nsw-sc-gen-23-003', 'fed-gpn-ai-01', 'oaic-01'],
      },
      {
        id: 'sys-2',
        deploymentStatus: 'production' as const,
        riskTier: 'critical' as const,
        usesAdmApp17: true,
        linkedObligationIds: ['oaic-01'],
      },
      {
        id: 'sys-3',
        deploymentStatus: 'retired' as const,
        riskTier: 'low' as const,
        usesAdmApp17: false,
        linkedObligationIds: [],
      },
    ];

    const responses = [
      {
        obligationId: 'nsw-sc-gen-23-003',
        policyId: 'nsw-sc-gen-23',
        readinessStatus: 'drift_review_required' as const,
      },
      {
        obligationId: 'fed-gpn-ai-01',
        policyId: 'fed-gpn-ai',
        readinessStatus: 'evidence_recorded' as const,
      },
      {
        obligationId: 'oaic-01',
        policyId: 'oaic-commercial-ai',
        readinessStatus: 'evidence_recorded' as const,
      },
    ];

    const driftEvents = [
      { policyId: 'nsw-sc-gen-23', acknowledgedAt: null },
      { policyId: 'fed-gpn-ai', acknowledgedAt: null },
      { policyId: 'oaic-commercial-ai', acknowledgedAt: '2026-10-10T00:00:00.000Z' },
    ];

    const impacts = computeSystemDriftImpacts(systems, responses, driftEvents, {
      'nsw-sc-gen-23': 'SC Gen 23',
      'fed-gpn-ai': 'Federal Court GPN-AI',
      'oaic-commercial-ai': 'OAIC Commercial AI',
    });

    expect(impacts['sys-1']).toEqual({
      systemId: 'sys-1',
      openDriftCount: 2,
      impactedPolicyIds: ['nsw-sc-gen-23', 'fed-gpn-ai'],
      impactedPolicyTitles: ['SC Gen 23', 'Federal Court GPN-AI'],
      impactedObligationIds: ['nsw-sc-gen-23-003', 'fed-gpn-ai-01'],
    });
    expect(impacts['sys-2']).toEqual({
      systemId: 'sys-2',
      openDriftCount: 0,
      impactedPolicyIds: [],
      impactedPolicyTitles: [],
      impactedObligationIds: [],
    });
    expect(impacts['sys-3'].openDriftCount).toBe(0);

    const summary = summarizeAiSystems(systems, impacts);
    expect(summary).toEqual({
      total: 3,
      inProduction: 2,
      pilot: 0,
      planned: 0,
      retired: 1,
      admApp17Count: 1,
      driftImpactedCount: 1,
      highOrCriticalCount: 2,
      byRiskTier: { low: 1, medium: 0, high: 1, critical: 1 },
      byDeploymentStatus: { planned: 0, pilot: 0, production: 2, retired: 1 },
    });
  });

  it('builds 4 realistic demo AI systems dynamically linked to live obligations and open drifts', () => {
    const detail = buildDemoAssessmentDetail({ todayDate: '2026-12-04' });
    const systems = buildDemoAiSystems(detail);
    const validObligationIds = new Set(detail.responses.map((r) => r.obligationId));

    expect(systems).toHaveLength(4);
    expect(systems.map((s) => s.name)).toEqual([
      'Claims Eligibility Triage Model',
      'Litigation Drafting Copilot',
      'Client Matter Intake Assistant',
      'Internal Precedent Search',
    ]);

    const claims = systems.find((s) => s.name === 'Claims Eligibility Triage Model');
    const litigation = systems.find((s) => s.name === 'Litigation Drafting Copilot');
    const intake = systems.find((s) => s.name === 'Client Matter Intake Assistant');
    const precedent = systems.find((s) => s.name === 'Internal Precedent Search');

    expect(claims?.dataClassification).toBe('personal_information');
    expect(claims?.riskTier).toBe('critical');
    expect(claims?.usesAdmApp17).toBe(true);

    expect(litigation?.dataClassification).toBe('court_restricted');
    expect(litigation?.riskTier).toBe('high');

    expect(intake?.dataClassification).toBe('confidential_client');
    expect(intake?.riskTier).toBe('high');

    expect(precedent?.dataClassification).toBe('internal');
    expect(precedent?.riskTier).toBe('low');

    for (const system of systems) {
      expect(system.linkedObligationIds.length).toBeGreaterThan(0);
      for (const obligationId of system.linkedObligationIds) {
        expect(validObligationIds.has(obligationId)).toBe(true);
      }
    }

    const impacts = computeSystemDriftImpacts(
      systems,
      detail.responses,
      detail.driftEvents,
      detail.catalog.policies,
    );
    expect(impacts[litigation!.id].openDriftCount).toBeGreaterThan(0);
    expect(impacts[litigation!.id].impactedPolicyIds).toContain('federal-court-gpn-ai');
    expect(impacts[litigation!.id].impactedPolicyIds).toContain('nsw-supreme-court-sc-gen-23');
    expect(impacts[intake!.id].openDriftCount).toBeGreaterThan(0);
    expect(impacts[precedent!.id].openDriftCount).toBe(0);
  });
});

describe('ai-systems-store 42P01 resilience and strict org scoping', () => {
  it('returns empty results on Postgres 42P01 for read queries and rethrows other errors', async () => {
    const missingTableQuery = (async () => {
      const error = new Error('relation "ai_systems" does not exist') as Error & {
        code: string;
      };
      error.code = '42P01';
      throw error;
    }) as unknown as DbQuery;

    await expect(
      listAssessmentAiSystems(missingTableQuery, { orgId: ORG, assessmentId: ASSESSMENT }),
    ).resolves.toEqual([]);
    await expect(
      listOrgAiSystemsSummary(missingTableQuery, { orgId: ORG }),
    ).resolves.toEqual([]);
    await expect(
      countImpactedAiSystemsForOrgDrift(missingTableQuery, {
        orgId: ORG,
        policyIds: ['federal-court-gpn-ai'],
      }),
    ).resolves.toEqual({
      impactedSystemCount: 0,
      impactedSystemNames: [],
      byPolicyId: {},
    });

    const unexpectedQuery = (async () => {
      const error = new Error('connection timeout') as Error & { code: string };
      error.code = '08006';
      throw error;
    }) as unknown as DbQuery;

    await expect(
      listAssessmentAiSystems(unexpectedQuery, { orgId: ORG, assessmentId: ASSESSMENT }),
    ).rejects.toThrow('connection timeout');
    await expect(
      listOrgAiSystemsSummary(unexpectedQuery, { orgId: ORG }),
    ).rejects.toThrow('connection timeout');
    await expect(
      countImpactedAiSystemsForOrgDrift(unexpectedQuery, {
        orgId: ORG,
        policyIds: ['federal-court-gpn-ai'],
      }),
    ).rejects.toThrow('connection timeout');
  });

  it('scopes list queries strictly by org_id and maps obligations and reviews', async () => {
    const seenCalls: Array<{ sql: string; values: readonly unknown[] | undefined }> = [];
    const query = (async (sql: string, values?: readonly unknown[]) => {
      seenCalls.push({ sql, values });
      if (sql.includes('FROM ai_systems')) {
        return {
          rows: [
            {
              id: SYSTEM_ID,
              org_id: ORG,
              assessment_id: ASSESSMENT,
              name: 'Claims Eligibility Triage Model',
              vendor: 'Internal',
              model_or_platform: 'Azure ML Sydney',
              deployment_status: 'production',
              risk_tier: 'critical',
              owner_name: 'CPO',
              owner_email: 'cpo@firm.com.au',
              data_classification: 'personal_information',
              uses_adm_app17: true,
              purpose_summary: 'Automated claims eligibility scoring.',
              last_reviewed_at: '2026-12-01T00:00:00.000Z',
              created_at: '2026-11-01T00:00:00.000Z',
              updated_at: '2026-12-01T00:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM ai_system_obligations')) {
        return {
          rows: [
            {
              system_id: SYSTEM_ID,
              obligation_id: 'instrument:oaic-app-1-7-adm-transparency-guidance',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM ai_system_reviews')) {
        return {
          rows: [{ system_id: SYSTEM_ID, review_id: REVIEW_ID }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    const systems = await listAssessmentAiSystems(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
    });
    expect(systems).toHaveLength(1);
    expect(systems[0].orgId).toBe(ORG);
    expect(systems[0].usesAdmApp17).toBe(true);
    expect(systems[0].linkedObligationIds).toEqual([
      'instrument:oaic-app-1-7-adm-transparency-guidance',
    ]);
    expect(systems[0].linkedReviewIds).toEqual([REVIEW_ID]);

    const summaryList = await listOrgAiSystemsSummary(query, { orgId: ORG });
    expect(summaryList).toHaveLength(1);
    expect(summaryList[0].orgId).toBe(ORG);

    for (const call of seenCalls) {
      expect(call.sql).toContain('org_id =');
      expect(call.values).toContain(ORG);
    }
  });
});

describe('ai-systems-store RBAC, validation, archived protection, CRUD, and drift counts', () => {
  it('enforces contributor for create/update, auditor for delete, and validates inputs', async () => {
    const noopQuery = (async () => ({ rows: [], rowCount: 0 })) as unknown as DbQuery;

    await expect(
      createAiSystem(noopQuery, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        actorUserId: USER,
        actorRole: 'viewer',
        name: 'Blocked System',
        vendor: 'Vendor Co',
        modelOrPlatform: 'Model X',
      }),
    ).rejects.toBeInstanceOf(AuthError);

    await expect(
      updateAiSystem(noopQuery, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        systemId: SYSTEM_ID,
        actorUserId: USER,
        actorRole: 'viewer',
        patch: { deploymentStatus: 'retired' },
      }),
    ).rejects.toBeInstanceOf(AuthError);

    await expect(
      deleteAiSystem(noopQuery, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        systemId: SYSTEM_ID,
        actorRole: 'contributor',
      }),
    ).rejects.toBeInstanceOf(AuthError);

    await expect(
      createAiSystem(noopQuery, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        actorUserId: USER,
        actorRole: 'contributor',
        name: 'A',
        vendor: 'Vendor Co',
        modelOrPlatform: 'Model X',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createAiSystem(noopQuery, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        actorUserId: USER,
        actorRole: 'contributor',
        name: 'Bad Email System',
        vendor: 'Vendor Co',
        modelOrPlatform: 'Model X',
        ownerEmail: 'not-an-email',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createAiSystem(noopQuery, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        actorUserId: USER,
        actorRole: 'contributor',
        name: 'Bad Review Link',
        vendor: 'Vendor Co',
        modelOrPlatform: 'Model X',
        linkedReviewIds: ['not-a-uuid'],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('blocks create, update, and delete on archived assessments with ConflictError (409)', async () => {
    const writes: string[] = [];
    const query = (async (sql: string) => {
      if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) {
        writes.push(sql);
      }
      if (sql.includes('FROM ai_systems s')) {
        return {
          rows: [
            {
              id: SYSTEM_ID,
              org_id: ORG,
              assessment_id: ASSESSMENT,
              name: 'Archived System',
              vendor: 'Vendor',
              model_or_platform: 'Model',
              deployment_status: 'production',
              risk_tier: 'high',
              owner_name: 'Owner',
              owner_email: 'owner@firm.com.au',
              data_classification: 'internal',
              uses_adm_app17: false,
              purpose_summary: 'Summary',
              last_reviewed_at: null,
              created_at: '2026-12-01T00:00:00.000Z',
              updated_at: '2026-12-01T00:00:00.000Z',
              assessment_status: 'archived',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM assessments')) {
        return { rows: [{ id: ASSESSMENT, status: 'archived' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    await expect(
      createAiSystem(query, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        actorUserId: USER,
        actorRole: 'owner',
        name: 'New System',
        vendor: 'Vendor Co',
        modelOrPlatform: 'Model X',
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      updateAiSystem(query, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        systemId: SYSTEM_ID,
        actorUserId: USER,
        actorRole: 'owner',
        patch: { deploymentStatus: 'retired' },
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      deleteAiSystem(query, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        systemId: SYSTEM_ID,
        actorRole: 'owner',
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(writes).toEqual([]);
  });

  it('persists create, update, and delete cleanly and counts impacted active systems for org drift', async () => {
    const query = (async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('SELECT id, status') && sql.includes('FROM assessments')) {
        return { rows: [{ id: ASSESSMENT, status: 'active' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO ai_systems')) {
        return {
          rows: [
            {
              id: SYSTEM_ID,
              org_id: values[0],
              assessment_id: values[1],
              name: values[2],
              vendor: values[3],
              model_or_platform: values[4],
              deployment_status: values[5],
              risk_tier: values[6],
              owner_name: values[7],
              owner_email: values[8],
              data_classification: values[9],
              uses_adm_app17: values[10],
              purpose_summary: values[11],
              last_reviewed_at: values[12],
              created_at: values[14],
              updated_at: values[14],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO ai_system_reviews')) {
        return { rows: [{ review_id: REVIEW_ID }], rowCount: 1 };
      }
      if (sql.includes('SELECT DISTINCT s.id AS system_id')) {
        return {
          rows: [
            {
              system_id: SYSTEM_ID,
              system_name: 'Litigation Drafting Copilot',
              policy_id: 'federal-court-gpn-ai',
            },
            {
              system_id: SYSTEM_ID,
              system_name: 'Litigation Drafting Copilot',
              policy_id: 'nsw-supreme-court-sc-gen-23',
            },
          ],
          rowCount: 2,
        };
      }
      if (sql.includes('FROM ai_systems s') && sql.includes('JOIN assessments a')) {
        return {
          rows: [
            {
              id: SYSTEM_ID,
              org_id: ORG,
              assessment_id: ASSESSMENT,
              name: 'Litigation Drafting Copilot',
              vendor: 'LexAssist Enterprise AU',
              model_or_platform: 'Sydney LLM',
              deployment_status: 'pilot',
              risk_tier: 'high',
              owner_name: 'Head of Litigation',
              owner_email: 'litigation@firm.com.au',
              data_classification: 'court_restricted',
              uses_adm_app17: false,
              purpose_summary: 'Drafting outlines.',
              last_reviewed_at: null,
              created_at: '2026-12-01T00:00:00.000Z',
              updated_at: '2026-12-01T00:00:00.000Z',
              assessment_status: 'active',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('UPDATE ai_systems')) {
        return {
          rows: [
            {
              id: SYSTEM_ID,
              org_id: ORG,
              assessment_id: ASSESSMENT,
              name: values[3],
              vendor: values[4],
              model_or_platform: values[5],
              deployment_status: values[6],
              risk_tier: values[7],
              owner_name: values[8],
              owner_email: values[9],
              data_classification: values[10],
              uses_adm_app17: values[11],
              purpose_summary: values[12],
              last_reviewed_at: values[13],
              created_at: '2026-12-01T00:00:00.000Z',
              updated_at: values[15],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT obligation_id')) {
        return { rows: [{ obligation_id: 'federal-court-gpn-ai-01' }], rowCount: 1 };
      }
      if (sql.includes('SELECT review_id')) {
        return { rows: [{ review_id: REVIEW_ID }], rowCount: 1 };
      }
      if (sql.includes('DELETE FROM ai_systems')) {
        return { rows: [{ id: SYSTEM_ID }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    const created = await createAiSystem(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
      actorUserId: USER,
      actorRole: 'contributor',
      name: 'Litigation Drafting Copilot',
      vendor: 'LexAssist Enterprise AU',
      modelOrPlatform: 'Sydney LLM',
      deploymentStatus: 'pilot',
      riskTier: 'high',
      ownerName: 'Head of Litigation',
      ownerEmail: 'LITIGATION@FIRM.COM.AU',
      dataClassification: 'court_restricted',
      usesAdmApp17: false,
      purposeSummary: 'Drafting outlines.',
      linkedObligationIds: ['federal-court-gpn-ai-01', 'federal-court-gpn-ai-01'],
      linkedReviewIds: [REVIEW_ID],
    });

    expect(created).not.toBeNull();
    expect(created?.ownerEmail).toBe('litigation@firm.com.au');
    expect(created?.linkedObligationIds).toEqual(['federal-court-gpn-ai-01']);
    expect(created?.linkedReviewIds).toEqual([REVIEW_ID]);

    const updated = await updateAiSystem(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
      systemId: SYSTEM_ID,
      actorUserId: USER,
      actorRole: 'contributor',
      patch: { deploymentStatus: 'production', usesAdmApp17: true },
    });
    expect(updated?.deploymentStatus).toBe('production');
    expect(updated?.usesAdmApp17).toBe(true);
    expect(updated?.linkedObligationIds).toEqual(['federal-court-gpn-ai-01']);
    expect(updated?.linkedReviewIds).toEqual([REVIEW_ID]);

    const driftImpact = await countImpactedAiSystemsForOrgDrift(query, {
      orgId: ORG,
      policyIds: ['federal-court-gpn-ai', 'nsw-supreme-court-sc-gen-23'],
    });
    expect(driftImpact).toEqual({
      impactedSystemCount: 1,
      impactedSystemNames: ['Litigation Drafting Copilot'],
      byPolicyId: {
        'federal-court-gpn-ai': {
          count: 1,
          systemNames: ['Litigation Drafting Copilot'],
        },
        'nsw-supreme-court-sc-gen-23': {
          count: 1,
          systemNames: ['Litigation Drafting Copilot'],
        },
      },
    });

    const deleted = await deleteAiSystem(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
      systemId: SYSTEM_ID,
      actorRole: 'auditor',
    });
    expect(deleted).toBe(true);
  });

  it('rejects linking a review that does not belong to the active organisation and assessment', async () => {
    const query = (async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('SELECT id, status') && sql.includes('FROM assessments')) {
        return { rows: [{ id: ASSESSMENT, status: 'active' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO ai_systems')) {
        return {
          rows: [
            {
              id: SYSTEM_ID,
              org_id: values[0],
              assessment_id: values[1],
              name: values[2],
              vendor: values[3],
              model_or_platform: values[4],
              deployment_status: values[5],
              risk_tier: values[6],
              owner_name: values[7],
              owner_email: values[8],
              data_classification: values[9],
              uses_adm_app17: values[10],
              purpose_summary: values[11],
              last_reviewed_at: values[12],
              created_at: values[14],
              updated_at: values[14],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO ai_system_reviews')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    await expect(
      createAiSystem(query, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        actorUserId: USER,
        actorRole: 'contributor',
        name: 'Cross-Tenant Link Attempt',
        vendor: 'Vendor Co',
        modelOrPlatform: 'Model X',
        linkedReviewIds: [REVIEW_ID],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
