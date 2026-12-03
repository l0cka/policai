import { describe, expect, it, vi } from 'vitest';
import { AuthError } from './auth';
import type { AuditCatalog } from './catalog';
import type { DbQuery } from './db';
import {
  acknowledgeDriftEvent,
  detectResponseDrifts,
  deliverDriftAlerts,
  recordDriftEvents,
  type RunInTransaction,
  validateDriftWebhookUrl,
  verifyDriftSyncSecret,
} from './drift-sync';
import type { EmailTransport } from './email';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const ASSESS_ID = '22222222-2222-4222-8222-222222222222';
const RESP_CHANGED = '33333333-3333-4333-8333-333333333333';
const RESP_STABLE = '44444444-4444-4444-8444-444444444444';
const DRIFT_EVENT_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '66666666-6666-4666-8666-666666666666';
const OTHER_ORG_ID = '77777777-7777-4777-8777-777777777777';

interface FakeOrg {
  id: string;
  name: string;
  drift_alert_email: string | null;
  drift_webhook_url: string | null;
}

/** One pending drift event per organisation, with commit and rollback. */
function createAlertDb(orgs: FakeOrg[]) {
  let notified = new Set<string>();

  const query: DbQuery = async (sql: string, values) => {
    const orgId = String(values?.[0] ?? '');
    if (sql.includes('SELECT DISTINCT org_id')) {
      const rows = orgs.filter((org) => !notified.has(org.id)).map((org) => ({ org_id: org.id }));
      return { rows, rowCount: rows.length } as never;
    }
    if (sql.includes('FROM organisations o')) {
      const rows = orgs
        .filter((org) => org.id === orgId)
        .map((org) => ({ ...org, owner_email: null }));
      return { rows, rowCount: rows.length } as never;
    }
    if (sql.includes('UPDATE drift_events')) {
      if (notified.has(orgId)) return { rows: [], rowCount: 0 } as never;
      notified.add(orgId);
      const rows = [
        {
          assessment_id: ASSESS_ID,
          assessment_title: 'Court Readiness 2026',
          policy_id: 'nsw-sc-gen-23',
          affected_obligation_count: 1,
          previous_source_hash: 'c'.repeat(64),
          new_source_hash: 'd'.repeat(64),
        },
      ];
      return { rows, rowCount: rows.length } as never;
    }
    throw new Error(`Unexpected SQL in alert fake: ${sql}`);
  };

  const runInTransaction: RunInTransaction = async (fn) => {
    const before = new Set(notified);
    try {
      return await fn(query);
    } catch (error) {
      notified = before;
      throw error;
    }
  };

  return { runInTransaction, notifiedOrgs: () => [...notified].sort() };
}

const CATALOG_V2: AuditCatalog = {
  catalogVersion: '2'.repeat(64),
  generatedAt: '2026-12-02T00:30:00.000Z',
  policies: [
    {
      id: 'nsw-sc-gen-23',
      title: 'NSW Supreme Court Practice Note SC Gen 23',
      jurisdiction: 'nsw',
      type: 'practice_note',
      status: 'active',
      themes: ['courts'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      checkedAt: '2026-12-02',
      revisionHash: 'b'.repeat(64),
      sourceContentHash: 'd'.repeat(64),
    },
    {
      id: 'dta-ai-policy',
      title: 'DTA Policy for the Responsible Use of AI in Government v2.2',
      jurisdiction: 'federal',
      type: 'policy',
      status: 'active',
      themes: ['government'],
      sourceUrl: 'https://www.digital.gov.au/policy/ai',
      checkedAt: '2026-11-30',
      revisionHash: 'e'.repeat(64),
      sourceContentHash: 'f'.repeat(64),
    },
  ],
  ruleScopes: [],
  obligations: [
    {
      id: 'nsw-sc-gen-23:1',
      policyId: 'nsw-sc-gen-23',
      domain: 'court',
      actor: 'Legal practitioners',
      modality: 'must_not',
      action: 'Use GenAI to draft affidavits',
      conditions: [],
      exceptions: [],
      topics: ['affidavits'],
      source: {
        url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
        contentHash: 'd'.repeat(64),
        locator: 'para 10',
        quote: 'Updated verbatim quote',
      },
    },
    {
      id: 'dta-ai-policy:1',
      policyId: 'dta-ai-policy',
      domain: 'government',
      actor: 'Agencies',
      modality: 'must',
      action: 'Publish AI transparency statement',
      conditions: [],
      exceptions: [],
      topics: ['transparency'],
      source: {
        url: 'https://www.digital.gov.au/policy/ai',
        contentHash: 'f'.repeat(64),
        locator: 's 4',
        quote: 'Agencies must publish a transparency statement.',
      },
    },
  ],
};

describe('SHA-256 regulatory drift engine and alerts', () => {
  it('validates drift webhook URLs against SSRF and verifies sync secret in constant time', () => {
    expect(validateDriftWebhookUrl('')).toBeNull();
    expect(validateDriftWebhookUrl('https://hooks.slack.com/services/T0/B0/XX')).toBe(
      'https://hooks.slack.com/services/T0/B0/XX',
    );
    expect(() => validateDriftWebhookUrl('http://hooks.slack.com/services/T0')).toThrow(/https/i);
    expect(() => validateDriftWebhookUrl('https://127.0.0.1/hook')).toThrow(/public HTTPS/i);
    expect(() => validateDriftWebhookUrl('https://169.254.169.254/latest')).toThrow(
      /public HTTPS/i,
    );
    expect(() => validateDriftWebhookUrl('https://localhost/hook')).toThrow(/public HTTPS/i);
    for (const hostile of [
      'https://localhost./hook',
      'https://api.localhost/hook',
      'https://[::ffff:127.0.0.1]/hook',
      'https://[::ffff:a9fe:a9fe]/hook',
      'https://[::]/hook',
      'https://0x7f000001/hook',
      'https://100.64.0.1/hook',
      'https://metadata.google.internal/hook',
    ]) {
      expect(() => validateDriftWebhookUrl(hostile), hostile).toThrow(/public HTTPS/i);
    }

    expect(verifyDriftSyncSecret('secret-abc', 'secret-abc')).toBe(true);
    expect(verifyDriftSyncSecret('secret-abd', 'secret-abc')).toBe(false);
    expect(verifyDriftSyncSecret('short', 'secret-abc')).toBe(false);
    expect(verifyDriftSyncSecret(null, 'secret-abc')).toBe(false);
  });

  it('detects drift only on responses whose pinned policy/source hashes changed', () => {
    const drifts = detectResponseDrifts(
      [
        {
          id: RESP_CHANGED,
          orgId: ORG_ID,
          assessmentId: ASSESS_ID,
          assessmentTitle: 'Court Readiness 2026',
          policyId: 'nsw-sc-gen-23',
          obligationId: 'nsw-sc-gen-23:1',
          readinessStatus: 'evidence_recorded',
          pinnedPolicyRevisionHash: 'a'.repeat(64),
          pinnedSourceContentHash: 'c'.repeat(64),
        },
        {
          id: RESP_STABLE,
          orgId: ORG_ID,
          assessmentId: ASSESS_ID,
          assessmentTitle: 'Court Readiness 2026',
          policyId: 'dta-ai-policy',
          obligationId: 'dta-ai-policy:1',
          readinessStatus: 'evidence_recorded',
          pinnedPolicyRevisionHash: 'e'.repeat(64),
          pinnedSourceContentHash: 'f'.repeat(64),
        },
      ],
      CATALOG_V2,
    );

    expect(drifts).toHaveLength(1);
    expect(drifts[0].policyId).toBe('nsw-sc-gen-23');
    expect(drifts[0].responseIds).toEqual([RESP_CHANGED]);
    expect(drifts[0].newSourceHash).toBe('d'.repeat(64));
  });

  it('records drifted responses once and stays idempotent on rerun', async () => {
    const seenEvents = new Set<string>();
    const updatedResponses: string[] = [];

    const query: DbQuery = vi.fn(async (sql: string, values) => {
      if (sql.includes('INSERT INTO catalog_snapshots')) {
        return { rows: [{ catalog_version: CATALOG_V2.catalogVersion }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM obligation_responses r')) {
        return {
          rows: [
            {
              id: RESP_CHANGED,
              org_id: ORG_ID,
              assessment_id: ASSESS_ID,
              assessment_title: 'Court Readiness 2026',
              policy_id: 'nsw-sc-gen-23',
              obligation_id: 'nsw-sc-gen-23:1',
              readiness_status: 'evidence_recorded',
              pinned_policy_revision_hash: 'a'.repeat(64),
              pinned_source_content_hash: 'c'.repeat(64),
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('INSERT INTO drift_events')) {
        const key = `${values?.[1]}:${values?.[2]}:${values?.[4]}:${values?.[6]}`;
        if (seenEvents.has(key)) return { rows: [], rowCount: 0 } as never;
        seenEvents.add(key);
        return { rows: [{ id: DRIFT_EVENT_ID }], rowCount: 1 } as never;
      }
      if (sql.includes('UPDATE obligation_responses')) {
        updatedResponses.push(String(values?.[0]));
        return { rows: [], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    });

    const first = await recordDriftEvents({ query, catalog: CATALOG_V2 });
    expect(first).toEqual({
      catalogVersion: CATALOG_V2.catalogVersion,
      snapshotInserted: true,
      driftedPolicies: 1,
      driftedResponses: 1,
    });
    expect(updatedResponses).toEqual([RESP_CHANGED]);

    const second = await recordDriftEvents({ query, catalog: CATALOG_V2 });
    expect(second.driftedPolicies).toBe(0);
    expect(second.driftedResponses).toBe(0);
    expect(updatedResponses).toEqual([RESP_CHANGED]);
  });

  it('isolates a failing organisation and never resends a delivered digest', async () => {
    const db = createAlertDb([
      {
        id: ORG_ID,
        name: 'Harbour Legal',
        drift_alert_email: 'compliance@harbour.com.au',
        drift_webhook_url: null,
      },
      {
        id: OTHER_ORG_ID,
        name: 'Broken Hooks Pty Ltd',
        drift_alert_email: null,
        drift_webhook_url: 'https://hooks.example.com/broken',
      },
    ]);
    const sentEmails: { to: string; textBody: string }[] = [];
    const emailTransport: EmailTransport = {
      async send(msg) {
        sentEmails.push({ to: msg.to, textBody: msg.textBody });
        return { provider: 'postmark', messageId: 'pm-drift-1' };
      },
    };
    const webhookFetch = vi.fn(
      async () => new Response('nope', { status: 500 }),
    ) as unknown as typeof fetch;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const deliver = () =>
      deliverDriftAlerts({
        runInTransaction: db.runInTransaction,
        catalog: CATALOG_V2,
        emailTransport,
        webhookFetch,
      });

    expect(await deliver()).toEqual({ alertsSent: 1, alertFailures: 1 });
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe('compliance@harbour.com.au');
    expect(sentEmails[0].textBody).toContain('NSW Supreme Court Practice Note SC Gen 23');
    expect(db.notifiedOrgs()).toEqual([ORG_ID]);

    expect(await deliver()).toEqual({ alertsSent: 0, alertFailures: 1 });
    expect(sentEmails).toHaveLength(1);
    expect(webhookFetch).toHaveBeenCalledTimes(2);
  });

  it('marks a digest notified when one channel delivered and another failed', async () => {
    const db = createAlertDb([
      {
        id: ORG_ID,
        name: 'Harbour Legal',
        drift_alert_email: 'compliance@harbour.com.au',
        drift_webhook_url: 'https://hooks.example.com/broken',
      },
    ]);
    const send = vi.fn(async () => ({ provider: 'postmark' as const, messageId: 'pm-1' }));
    const webhookFetch = vi.fn(
      async () => new Response('nope', { status: 502 }),
    ) as unknown as typeof fetch;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const deliver = () =>
      deliverDriftAlerts({
        runInTransaction: db.runInTransaction,
        catalog: CATALOG_V2,
        emailTransport: { send },
        webhookFetch,
      });

    expect(await deliver()).toEqual({ alertsSent: 1, alertFailures: 1 });
    expect(await deliver()).toEqual({ alertsSent: 0, alertFailures: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(webhookFetch).toHaveBeenCalledTimes(1);
  });

  it('requires auditor+ role to acknowledge drift and advances pinned SHA-256 hashes', async () => {
    const queries: string[] = [];
    const query: DbQuery = vi.fn(async (sql: string) => {
      queries.push(sql);
      if (sql.includes('FROM drift_events')) {
        return {
          rows: [
            {
              id: DRIFT_EVENT_ID,
              policy_id: 'nsw-sc-gen-23',
              new_revision_hash: 'b'.repeat(64),
              new_source_hash: 'd'.repeat(64),
              acknowledged_at: null,
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM obligation_responses')) {
        return {
          rows: [{ id: RESP_CHANGED, readiness_status: 'drift_review_required' }],
          rowCount: 1,
        } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    });

    await expect(
      acknowledgeDriftEvent(query, {
        orgId: ORG_ID,
        assessmentId: ASSESS_ID,
        driftEventId: DRIFT_EVENT_ID,
        actorUserId: USER_ID,
        actorRole: 'contributor',
      }),
    ).rejects.toThrow(AuthError);

    const ack = await acknowledgeDriftEvent(query, {
      orgId: ORG_ID,
      assessmentId: ASSESS_ID,
      driftEventId: DRIFT_EVENT_ID,
      actorUserId: USER_ID,
      actorRole: 'auditor',
    });

    expect(ack).toEqual({ acknowledged: true, updatedResponses: 1 });
    expect(queries.some((sql) => sql.includes('UPDATE obligation_responses'))).toBe(true);
    expect(queries.some((sql) => sql.includes('INSERT INTO attestation_events'))).toBe(true);
    expect(queries.some((sql) => sql.includes('UPDATE drift_events'))).toBe(true);
  });

  it('attaches matching catalog chunkDiffs and falls back when diff_summary_json column is not yet migrated', async () => {
    const catalogWithDiff: AuditCatalog = {
      ...CATALOG_V2,
      chunkDiffs: {
        'nsw-sc-gen-23': {
          policyId: 'nsw-sc-gen-23',
          previousSourceHash: 'c'.repeat(64),
          newSourceHash: 'd'.repeat(64),
          generatedAt: '2026-12-02T00:30:00.000Z',
          added: [
            {
              locator: 'para 14A',
              headingPath: ['Affidavits'],
              newExcerpt: 'Practitioners must certify no GenAI altered witness evidence.',
            },
          ],
          modified: [],
          removed: [],
        },
      },
    };

    const drifts = detectResponseDrifts(
      [
        {
          id: RESP_CHANGED,
          orgId: ORG_ID,
          assessmentId: ASSESS_ID,
          assessmentTitle: 'Court Readiness 2026',
          policyId: 'nsw-sc-gen-23',
          obligationId: 'nsw-sc-gen-23:1',
          readinessStatus: 'evidence_recorded',
          pinnedPolicyRevisionHash: 'a'.repeat(64),
          pinnedSourceContentHash: 'c'.repeat(64),
        },
      ],
      catalogWithDiff,
    );

    expect(drifts).toHaveLength(1);
    expect(drifts[0].diffSummary?.added).toHaveLength(1);

    let insertAttempts = 0;
    const query: DbQuery = async (sql: string) => {
      if (sql.includes('INSERT INTO catalog_snapshots')) {
        return { rows: [{ catalog_version: catalogWithDiff.catalogVersion }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM obligation_responses r')) {
        return {
          rows: [
            {
              id: RESP_CHANGED,
              org_id: ORG_ID,
              assessment_id: ASSESS_ID,
              assessment_title: 'Court Readiness 2026',
              policy_id: 'nsw-sc-gen-23',
              obligation_id: 'nsw-sc-gen-23:1',
              readiness_status: 'evidence_recorded',
              pinned_policy_revision_hash: 'a'.repeat(64),
              pinned_source_content_hash: 'c'.repeat(64),
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('INSERT INTO drift_events')) {
        insertAttempts += 1;
        if (sql.includes('diff_summary_json')) {
          const err = new Error('column "diff_summary_json" does not exist') as Error & { code?: string };
          err.code = '42703';
          throw err;
        }
        return { rows: [{ id: DRIFT_EVENT_ID }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    };

    const summary = await recordDriftEvents({ query, catalog: catalogWithDiff });
    expect(summary.driftedPolicies).toBe(1);
    expect(insertAttempts).toBe(2);
  });
});
