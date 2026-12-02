import { describe, expect, it } from 'vitest';
import type { DbQuery } from './db';
import { acknowledgeDriftEvent } from './drift-sync';
import { ConflictError } from './errors';
import {
  ARCHIVED_ASSESSMENT_MESSAGE,
  bulkUpdateObligationResponses,
  updateAssessmentMeta,
  updateObligationResponse,
} from './workspace';

const ORG = '11111111-1111-4111-8111-111111111111';
const ASSESSMENT = '22222222-2222-4222-8222-222222222222';
const RESPONSE = '33333333-3333-4333-8333-333333333333';
const DRIFT = '44444444-4444-4444-8444-444444444444';
const USER = '55555555-5555-4555-8555-555555555555';

function archiveStore(initialStatus: 'active' | 'archived') {
  const state = { status: initialStatus as string, writes: [] as string[] };
  const query = (async (sql: string, values: unknown[] = []) => {
    if (/^\s*(UPDATE|INSERT)/.test(sql)) state.writes.push(sql.trim().split(/\s+/).slice(0, 2).join(' '));
    if (sql.includes('UPDATE assessments')) {
      state.status = String(values[4]);
      return {
        rows: [{ id: ASSESSMENT, title: 'FY26 AI', matter_or_system_ref: null, status: state.status, updated_at: '2026-12-02T00:00:00.000Z' }],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM drift_events d')) {
      return {
        rows: [{ id: DRIFT, policy_id: 'p1', new_revision_hash: 'r'.repeat(64), new_source_hash: 's'.repeat(64), acknowledged_at: null, assessment_status: state.status }],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM obligation_responses r')) {
      return {
        rows: [{
          id: RESPONSE, org_id: ORG, assessment_id: ASSESSMENT, policy_id: 'p1', obligation_id: 'p1-001',
          readiness_status: 'not_assessed', owner_name: null, control_notes: '', evidence_links: [], due_date: null,
          pinned_policy_revision_hash: 'r'.repeat(64), pinned_source_content_hash: 's'.repeat(64),
          attested_by: null, attested_at: null, updated_at: '2026-12-01T00:00:00.000Z', assessment_status: state.status,
        }],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM assessments')) {
      return {
        rows: [{ id: ASSESSMENT, title: 'FY26 AI', matter_or_system_ref: null, status: state.status }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  }) as unknown as DbQuery;
  return { state, query };
}

describe('archived assessments are read-only', () => {
  it('rejects response edits, bulk edits and drift acknowledgements with a conflict and writes nothing', async () => {
    const { state, query } = archiveStore('archived');

    await expect(
      updateObligationResponse(query, {
        orgId: ORG, assessmentId: ASSESSMENT, responseId: RESPONSE,
        actorUserId: USER, actorRole: 'owner', patch: { ownerName: 'CISO' },
      }),
    ).rejects.toThrow(new ConflictError(ARCHIVED_ASSESSMENT_MESSAGE));

    await expect(
      bulkUpdateObligationResponses(query, {
        orgId: ORG, assessmentId: ASSESSMENT, actorRole: 'owner',
        responseIds: [RESPONSE], patch: { priority: 'high' },
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      acknowledgeDriftEvent(query, {
        orgId: ORG, assessmentId: ASSESSMENT, driftEventId: DRIFT,
        actorUserId: USER, actorRole: 'auditor',
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(state.writes).toEqual([]);
  });

  it('lets an auditor reactivate an archived assessment, after which edits are accepted again', async () => {
    const { state, query } = archiveStore('archived');

    const reactivated = await updateAssessmentMeta(query, {
      orgId: ORG, assessmentId: ASSESSMENT, actorRole: 'auditor', patch: { status: 'active' },
    });
    expect(reactivated?.status).toBe('active');

    await expect(
      bulkUpdateObligationResponses(query, {
        orgId: ORG, assessmentId: ASSESSMENT, actorRole: 'contributor',
        responseIds: [RESPONSE], patch: { priority: 'high' },
      }),
    ).resolves.toMatchObject({ updatedCount: 0 });
    expect(state.writes).toContain('UPDATE assessments');
  });
});
