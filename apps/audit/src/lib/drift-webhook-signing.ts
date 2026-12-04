import { createHmac, timingSafeEqual } from 'node:crypto';
import { API_PLAN_QUOTAS, API_UPGRADE_URL } from './api-keys';
import { AuthError } from './auth';
import type { AuditPolicyChunkDiff } from './catalog';
import { ValidationError } from './errors';
import { NON_LEGAL_ADVICE_NOTICE } from './export-pack';
import type { SubscriptionPlan } from './pricing';

export const DRIFT_WEBHOOK_TIMESTAMP_HEADER = 'X-Policai-Timestamp';
export const DRIFT_WEBHOOK_SIGNATURE_HEADER = 'X-Policai-Signature-256';
export const DRIFT_WEBHOOK_SIGNATURE_PREFIX = 'sha256=';
export const DEFAULT_DRIFT_WEBHOOK_TOLERANCE_SECONDS = 300;

export interface SignedDriftWebhookHeaders {
  'X-Policai-Timestamp': string;
  'X-Policai-Signature-256': string;
}

export interface StructuredDriftWebhookPayload {
  eventType: 'policai.audit.drift_detected';
  schemaVersion: '1.0';
  emittedAt: string;
  orgId: string;
  orgName: string;
  catalogVersion: string;
  assessmentId: string;
  assessmentTitle: string;
  policyId: string;
  policyTitle: string;
  previousSourceHash: string;
  newSourceHash: string;
  previousRevisionHash: string | null;
  newRevisionHash: string | null;
  affectedObligations: number;
  diffSummary: AuditPolicyChunkDiff | null;
  impactedSystemIds: string[];
  policaiUrl: string;
  workspaceUrl: string;
  notice: string;
}

export interface BuildStructuredDriftWebhookInput {
  plan: SubscriptionPlan;
  orgId: string;
  orgName: string;
  catalogVersion: string;
  assessmentId: string;
  assessmentTitle?: string;
  policyId: string;
  policyTitle?: string;
  previousSourceHash: string;
  newSourceHash: string;
  previousRevisionHash?: string | null;
  newRevisionHash?: string | null;
  affectedObligations?: number;
  diffSummary: AuditPolicyChunkDiff | null;
  impactedSystemIds: readonly string[];
  appOrigin?: string;
  emittedAt?: string;
}

export function isSignedDriftWebhookPlanEligible(plan: SubscriptionPlan): boolean {
  return API_PLAN_QUOTAS[plan].signedWebhooks;
}

export function assertSignedDriftWebhookPlanEligible(plan: SubscriptionPlan): void {
  if (!isSignedDriftWebhookPlanEligible(plan)) {
    throw new AuthError(
      403,
      `Signed GRC drift webhooks are available on Team and Enterprise plans. Upgrade at ${API_UPGRADE_URL}.`,
    );
  }
}

function normalizeTimestamp(timestamp: string | number): string {
  if (typeof timestamp === 'number') {
    if (!Number.isFinite(timestamp) || timestamp < 0) {
      throw new ValidationError('Webhook timestamp must be a valid Unix epoch in seconds.');
    }
    return String(Math.floor(timestamp));
  }
  const trimmed = timestamp.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new ValidationError('Webhook timestamp must be a valid Unix epoch in seconds.');
  }
  return trimmed;
}

export function signDriftWebhookPayload(
  secret: string,
  timestamp: string | number,
  body: string,
): SignedDriftWebhookHeaders {
  const normalizedSecret = secret.trim();
  if (!normalizedSecret) {
    throw new ValidationError('Webhook signing secret is required.');
  }
  const normalizedTimestamp = normalizeTimestamp(timestamp);
  const digest = createHmac('sha256', normalizedSecret)
    .update(`${normalizedTimestamp}.${body}`, 'utf8')
    .digest('hex');

  return {
    'X-Policai-Timestamp': normalizedTimestamp,
    'X-Policai-Signature-256': `${DRIFT_WEBHOOK_SIGNATURE_PREFIX}${digest}`,
  };
}

export function verifyDriftWebhookSignature(input: {
  secret: string;
  timestamp: string | null | undefined;
  signature: string | null | undefined;
  body: string;
  toleranceSeconds?: number;
  nowMs?: number;
}): boolean {
  const secret = input.secret.trim();
  if (!secret || !input.timestamp || !input.signature) {
    return false;
  }
  const rawTimestamp = input.timestamp.trim();
  if (!/^\d+$/.test(rawTimestamp)) {
    return false;
  }
  const rawSignature = input.signature.trim();
  if (!rawSignature.startsWith(DRIFT_WEBHOOK_SIGNATURE_PREFIX)) {
    return false;
  }

  const parsedSeconds = Number.parseInt(rawTimestamp, 10);
  if (!Number.isFinite(parsedSeconds)) {
    return false;
  }

  const tolerance =
    typeof input.toleranceSeconds === 'number' &&
    Number.isFinite(input.toleranceSeconds) &&
    input.toleranceSeconds >= 0
      ? input.toleranceSeconds
      : DEFAULT_DRIFT_WEBHOOK_TOLERANCE_SECONDS;
  const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - parsedSeconds) > tolerance) {
    return false;
  }

  const expected = signDriftWebhookPayload(secret, rawTimestamp, input.body)[
    'X-Policai-Signature-256'
  ];
  const actualBuf = Buffer.from(rawSignature, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function buildStructuredDriftWebhookPayload(
  input: BuildStructuredDriftWebhookInput,
): StructuredDriftWebhookPayload {
  assertSignedDriftWebhookPlanEligible(input.plan);

  const appOrigin = (input.appOrigin ?? 'https://audit.policai.org').replace(/\/+$/, '');
  const uniqueSystemIds = Array.from(
    new Set(input.impactedSystemIds.map((id) => id.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, 'en'));

  return {
    eventType: 'policai.audit.drift_detected',
    schemaVersion: '1.0',
    emittedAt: input.emittedAt ?? new Date().toISOString(),
    orgId: input.orgId,
    orgName: input.orgName,
    catalogVersion: input.catalogVersion,
    assessmentId: input.assessmentId,
    assessmentTitle: input.assessmentTitle ?? input.assessmentId,
    policyId: input.policyId,
    policyTitle: input.policyTitle ?? input.policyId,
    previousSourceHash: input.previousSourceHash,
    newSourceHash: input.newSourceHash,
    previousRevisionHash: input.previousRevisionHash ?? null,
    newRevisionHash: input.newRevisionHash ?? null,
    affectedObligations: Math.max(0, Math.floor(input.affectedObligations ?? 0)),
    diffSummary: input.diffSummary,
    impactedSystemIds: uniqueSystemIds,
    policaiUrl: `https://policai.org/policies/${encodeURIComponent(input.policyId)}`,
    workspaceUrl: `${appOrigin}/workspaces/${encodeURIComponent(input.assessmentId)}`,
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

export function buildSignedDriftWebhookRequest(
  input: BuildStructuredDriftWebhookInput & {
    secret: string;
    timestamp?: string | number;
  },
): {
  payload: StructuredDriftWebhookPayload;
  body: string;
  headers: SignedDriftWebhookHeaders & { 'Content-Type': 'application/json' };
} {
  const payload = buildStructuredDriftWebhookPayload(input);
  const body = JSON.stringify(payload);
  const timestamp = input.timestamp ?? Math.floor(Date.now() / 1000);
  const signatureHeaders = signDriftWebhookPayload(input.secret, timestamp, body);
  return {
    payload,
    body,
    headers: {
      'Content-Type': 'application/json',
      ...signatureHeaders,
    },
  };
}
