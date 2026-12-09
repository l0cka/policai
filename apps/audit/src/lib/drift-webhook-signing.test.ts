import { describe, expect, it } from 'vitest';
import { AuthError } from './auth';
import {
  buildSignedDriftWebhookRequest,
  buildStructuredDriftWebhookPayload,
  isSignedDriftWebhookPlanEligible,
  signDriftWebhookPayload,
  verifyDriftWebhookSignature,
} from './drift-webhook-signing';
import { ValidationError } from './errors';

const SECRET = 'whsec_test_policai_audit_drift_secret_12345';
const BASE_TIME_MS = 1_796_361_600_000;
const BASE_TIMESTAMP = Math.floor(BASE_TIME_MS / 1000);

describe('drift-webhook-signing', () => {
  it('signs and verifies HMAC-SHA256 webhook payloads with replay window protection', () => {
    const body = JSON.stringify({ policyId: 'nsw-sc-gen-23', affectedObligations: 3 });
    const headers = signDriftWebhookPayload(SECRET, BASE_TIMESTAMP, body);

    expect(headers['X-Policai-Timestamp']).toBe(String(BASE_TIMESTAMP));
    expect(headers['X-Policai-Signature-256']).toMatch(/^sha256=[0-9a-f]{64}$/);

    expect(
      verifyDriftWebhookSignature({
        secret: SECRET,
        timestamp: headers['X-Policai-Timestamp'],
        signature: headers['X-Policai-Signature-256'],
        body,
        nowMs: BASE_TIME_MS + 30_000,
      }),
    ).toBe(true);

    expect(
      verifyDriftWebhookSignature({
        secret: SECRET,
        timestamp: headers['X-Policai-Timestamp'],
        signature: headers['X-Policai-Signature-256'],
        body: `${body} `,
        nowMs: BASE_TIME_MS + 30_000,
      }),
    ).toBe(false);

    expect(
      verifyDriftWebhookSignature({
        secret: 'wrong_secret',
        timestamp: headers['X-Policai-Timestamp'],
        signature: headers['X-Policai-Signature-256'],
        body,
        nowMs: BASE_TIME_MS + 30_000,
      }),
    ).toBe(false);

    expect(
      verifyDriftWebhookSignature({
        secret: SECRET,
        timestamp: headers['X-Policai-Timestamp'],
        signature: headers['X-Policai-Signature-256'],
        body,
        nowMs: BASE_TIME_MS + 600_000,
        toleranceSeconds: 300,
      }),
    ).toBe(false);

    expect(() => signDriftWebhookPayload('', BASE_TIMESTAMP, body)).toThrow(ValidationError);
    expect(() => signDriftWebhookPayload(SECRET, 'not-a-timestamp', body)).toThrow(ValidationError);
  });

  it('gates structured signed GRC drift webhooks to Team and Enterprise plans', () => {
    expect(isSignedDriftWebhookPlanEligible('free')).toBe(false);
    expect(isSignedDriftWebhookPlanEligible('practitioner')).toBe(false);
    expect(isSignedDriftWebhookPlanEligible('team')).toBe(true);
    expect(isSignedDriftWebhookPlanEligible('enterprise')).toBe(true);

    const common = {
      orgId: '11111111-1111-4111-8111-111111111111',
      orgName: 'Harbour Legal',
      catalogVersion: 'cat-2026-12-04',
      assessmentId: '22222222-2222-4222-8222-222222222222',
      assessmentTitle: 'Litigation AI Readiness',
      policyId: 'nsw-sc-gen-23',
      policyTitle: 'Supreme Court of NSW Practice Note SC Gen 23',
      previousSourceHash: 'a'.repeat(64),
      newSourceHash: 'b'.repeat(64),
      affectedObligations: 4,
      diffSummary: {
        policyId: 'nsw-sc-gen-23',
        previousSourceHash: 'a'.repeat(64),
        newSourceHash: 'b'.repeat(64),
        generatedAt: '2026-12-04T00:00:00.000Z',
        added: [{ locator: 'Paragraph 24', headingPath: ['Disclosure'], newExcerpt: 'New rule.' }],
        removed: [],
        modified: [],
      },
      impactedSystemIds: ['sys-2', 'sys-1', 'sys-2'],
    };

    expect(() =>
      buildStructuredDriftWebhookPayload({ ...common, plan: 'free' }),
    ).toThrow(AuthError);
    expect(() =>
      buildStructuredDriftWebhookPayload({ ...common, plan: 'practitioner' }),
    ).toThrow(AuthError);

    const signed = buildSignedDriftWebhookRequest({
      ...common,
      plan: 'team',
      secret: SECRET,
      timestamp: BASE_TIMESTAMP,
    });

    expect(signed.payload.assessmentId).toBe(common.assessmentId);
    expect(signed.payload.policyId).toBe('nsw-sc-gen-23');
    expect(signed.payload.previousSourceHash).toBe('a'.repeat(64));
    expect(signed.payload.newSourceHash).toBe('b'.repeat(64));
    expect(signed.payload.diffSummary?.added).toHaveLength(1);
    expect(signed.payload.impactedSystemIds).toEqual(['sys-1', 'sys-2']);
    expect(signed.payload.policaiUrl).toBe('https://policai.org/policies/nsw-sc-gen-23');
    expect(signed.payload.notice).toMatch(/not legal advice/i);
    expect(
      verifyDriftWebhookSignature({
        secret: SECRET,
        timestamp: signed.headers['X-Policai-Timestamp'],
        signature: signed.headers['X-Policai-Signature-256'],
        body: signed.body,
        nowMs: BASE_TIME_MS,
      }),
    ).toBe(true);
  });
});
