import { describe, expect, it, vi } from 'vitest';
import { AuthError } from './auth';
import type { AuditCatalog } from './catalog';
import type { DbQuery } from './db';
import {
  acknowledgeDriftEvent,
  detectResponseDrifts,
  runDriftSync,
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

  it('flips drifted responses, delivers email + webhook digests once, and stays idempotent on rerun', async () => {
    const seenEvents = new Set<string>();
    const updatedResponses: string[] = [];
    const sentEmails: { to: string; subject: string; textBody: string }[] = [];
    const webhookBodies: string[] = [];

    const emailTransport: EmailTransport = {
      async send(msg) {
        sentEmails.push({ to: msg.to, subject: msg.subject, textBody: msg.textBody });
        return { provider: 'postmark', messageId: 'pm-drift-1' };
      },
    };
    const webhookFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      webhookBodies.push(String(init?.body ?? ''));
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch;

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
      if (sql.includes('FROM organisations o')) {
        return {
          rows: [
            {
              name: 'Harbour Legal',
              drift_alert_email: 'compliance@harbour.com.au',
              drift_webhook_url: 'https://hooks.slack.com/services/T1/B1/SECRET',
              owner_email: 'owner@harbour.com.au',
            },
          ],
          rowCount: 1,
        } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    });

    const first = await runDriftSync({
      query,
      catalog: CATALOG_V2,
      emailTransport,
      webhookFetch,
    });
    expect(first).toEqual({
      catalogVersion: CATALOG_V2.catalogVersion,
      snapshotInserted: true,
      driftedPolicies: 1,
      driftedResponses: 1,
      alertsSent: 1,
    });
    expect(updatedResponses).toEqual([RESP_CHANGED]);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe('compliance@harbour.com.au');
    expect(sentEmails[0].textBody).toContain('NSW Supreme Court Practice Note SC Gen 23');
    expect(webhookBodies).toHaveLength(1);

    const second = await runDriftSync({
      query,
      catalog: CATALOG_V2,
      emailTransport,
      webhookFetch,
    });
    expect(second.driftedPolicies).toBe(0);
    expect(second.driftedResponses).toBe(0);
    expect(second.alertsSent).toBe(0);
    expect(sentEmails).toHaveLength(1);
    expect(webhookBodies).toHaveLength(1);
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
});
