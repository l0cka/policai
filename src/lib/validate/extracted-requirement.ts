import { z } from 'zod';
import { isAllowedSourceHost, sourceUrlsEqual } from '@/lib/source-url';
import { COURT_REQUIREMENT_STATUSES, type Policy } from '@/types';
import {
  SHA256,
  isNonEmptyString,
  isRecord,
  isTimestampString,
  type ValidationReport,
} from './primitives';
import {
  oneOf,
  optionalString,
  record,
  recordLabel,
  schemaErrors,
  sha256,
  text,
  textList,
  timestamp,
} from './schema';

const POLICY_MESSAGE = 'policyId must match a policy record';
const HOST_MESSAGE = 'source URL must be an allowed official host';

/**
 * One duty read out of a register instrument, with the wording that backs it.
 * Court requirements and instrument obligations share these fields.
 */
export const extractedRequirementFields = {
  id: text('missing id'),
  policyId: text(POLICY_MESSAGE),
  actor: text('missing actor'),
  action: text('missing action'),
  conditions: textList('conditions must contain non-empty strings'),
  exceptions: textList('exceptions must contain non-empty strings'),
  topics: textList('topics must contain non-empty strings'),
  source: record(
    {
      url: text(HOST_MESSAGE),
      contentHash: sha256('source contentHash must be SHA-256'),
      locator: text('source locator is required'),
      quote: text('exact source quote is required'),
    },
    'source evidence must be an object',
  ),
  extraction: record(
    {
      method: oneOf(['ai', 'manual'], 'invalid extraction method'),
      extractedAt: timestamp('invalid extraction timestamp'),
      extractedBy: text('extractor identity is required'),
    },
    'extraction evidence must be an object',
  ),
  verification: record(
    {
      status: oneOf(COURT_REQUIREMENT_STATUSES, 'invalid verification status'),
      reviewedAt: optionalString('reviewedAt must be a string'),
      reviewedBy: optionalString('reviewedBy must be a string'),
      notes: optionalString('review notes must be a string'),
    },
    'verification must be an object',
  ).superRefine((verification, context) => {
    if (verification.status === 'pending_review') return;
    if (!isTimestampString(verification.reviewedAt))
      context.addIssue({ code: 'custom', message: 'reviewed record needs a review timestamp' });
    if (!isNonEmptyString(verification.reviewedBy))
      context.addIssue({ code: 'custom', message: 'reviewed record needs a reviewer identity' });
  }),
};

interface ExtractedFile {
  /** File name used in messages. */
  name: string;
  /** What the file calls one of its records, in the plural. */
  noun: string;
  schema: z.ZodType;
  /** Why this policy cannot hold a record of this kind, if it cannot. */
  policyError?: (policy: Policy) => string | undefined;
}

/**
 * The fingerprint and page a record quotes must be those its policy was
 * verified against. Until the record itself is verified, a difference only
 * tells the editor that the source has moved.
 */
function sourceDrift(source: Record<string, unknown>, policy: Policy): string[] {
  const evidence = policy.verification?.source;
  const policyUrls = [policy.sourceUrl, evidence?.url, evidence?.finalUrl].filter(isNonEmptyString);
  const { url, contentHash } = source;
  const drift: string[] = [];
  if (
    typeof url === 'string' &&
    policyUrls.length > 0 &&
    !policyUrls.some((policyUrl) => sourceUrlsEqual(policyUrl, url))
  )
    drift.push('source URL');
  if (
    typeof contentHash === 'string' &&
    SHA256.test(contentHash) &&
    evidence?.contentHash !== contentHash
  )
    drift.push('source contentHash');
  return drift;
}

export function validateExtractedRequirements(
  records: readonly unknown[],
  policies: readonly Policy[],
  file: ExtractedFile,
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  const policiesById = new Map(policies.map((policy) => [policy.id, policy]));
  let pendingCount = 0;

  records.forEach((candidate, index) => {
    const label = recordLabel(candidate, file.name, index);
    errors.push(...schemaErrors(file.schema, candidate, label));
    if (!isRecord(candidate)) return;

    if (isNonEmptyString(candidate.id)) {
      if (ids.has(candidate.id)) errors.push(`${label}: duplicate id`);
      ids.add(candidate.id);
    }
    const policy = policiesById.get(String(candidate.policyId));
    const policyError = policy ? file.policyError?.(policy) : POLICY_MESSAGE;
    if (isNonEmptyString(candidate.policyId) && policyError) errors.push(`${label}: ${policyError}`);

    const status = isRecord(candidate.verification) ? candidate.verification.status : undefined;
    if (status === 'pending_review') pendingCount++;
    if (!isRecord(candidate.source)) return;
    if (isNonEmptyString(candidate.source.url) && !isAllowedSourceHost(candidate.source.url))
      errors.push(`${label}: ${HOST_MESSAGE}`);
    for (const what of policy ? sourceDrift(candidate.source, policy) : []) {
      if (status === 'verified')
        errors.push(`${label}: ${what} must match the verified policy source`);
      else if (status === 'pending_review')
        warnings.push(`${label}: ${what} differs from the current policy evidence`);
    }
  });

  if (pendingCount > 0) {
    warnings.push(
      `${file.name}: ${pendingCount} extracted ${file.noun} await editorial review and are withheld from public reads`,
    );
  }
  return { errors, warnings };
}
