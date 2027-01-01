import { COLLECTION_HEALTH_STATUSES, SOURCE_RUN_STATUSES, type CollectionMeta } from '@/types';
import { isFailureClass, publicFailureUrl } from '@/lib/pipeline/failure';
import { isHostKey } from '@/lib/pipeline/host-gate';
import { isNonEmptyString, isRecord, occursAfter, type ValidationReport } from './primitives';
import { count, field, oneOf, record, schemaErrors, text, timestamp } from './schema';

const isPublicUrl = (value: unknown) =>
  typeof value === 'string' && publicFailureUrl(value) === value;

const skippedLink = record(
  {
    url: field(
      (value) => isPublicUrl(value) && String(value).startsWith('https://'),
      'invalid url',
    ),
    because: oneOf(['decided_block', 'robots_disallowed', 'no_document_bytes'], 'invalid because'),
  },
  'must be an object',
);

const sourceResult = record(
  {
    sourceId: text('missing sourceId'),
    status: oneOf(SOURCE_RUN_STATUSES, 'invalid status'),
    coverageEligible: field((value) => typeof value === 'boolean', 'invalid coverageEligible').optional(),
    checkedAt: timestamp('invalid checkedAt'),
    durationMs: field((value) => Number.isFinite(value) && Number(value) >= 0, 'invalid durationMs'),
    itemCount: count('invalid itemCount').nullable(),
    candidateCount: count('invalid candidateCount'),
    newCandidateCount: count('invalid newCandidateCount'),
    failureClass: field(isFailureClass, 'invalid failureClass').optional(),
    failedUrl: field(isPublicUrl, 'invalid failedUrl').optional(),
    skippedLinked: field(
      (value) => Array.isArray(value) && value.length > 0,
      'skippedLinked must be a non-empty array',
    ).optional(),
  },
  'must be an object',
);

const collectionMeta = record(
  {
    lastCollectedAt: timestamp('invalid lastCollectedAt').nullable(),
    lastHealthyAt: timestamp('invalid lastHealthyAt').nullable(),
    lastUsableAt: timestamp('invalid lastUsableAt').nullable(),
    lastReviewedAt: timestamp('invalid lastReviewedAt').nullable(),
    collector: record(
      {
        health: oneOf(COLLECTION_HEALTH_STATUSES, 'invalid collector health'),
        successRate: field(
          (value) => typeof value === 'number' && value >= 0 && value <= 1,
          'collector successRate must be between 0 and 1',
        ),
        automaticSourceCount: count('collector automaticSourceCount must be a non-negative integer'),
        manualSourceCount: count('collector manualSourceCount must be a non-negative integer'),
        robotsUnverified: field(
          (value) =>
            Array.isArray(value) && value.every((host) => typeof host === 'string' && isHostKey(host)),
          'invalid collector robotsUnverified',
        ).optional(),
        sourceResults: field(Array.isArray, 'collector sourceResults must be an array'),
      },
      'missing collector',
    ),
  },
  'must be an object',
);

export function validateCollectionMeta(meta: CollectionMeta): ValidationReport {
  const errors = schemaErrors(collectionMeta, meta, 'meta');
  const collector = meta?.collector;
  if (!Array.isArray(collector?.sourceResults)) return { errors, warnings: [] };

  for (const [earlier, later] of [
    ['lastHealthyAt', 'lastUsableAt'],
    ['lastHealthyAt', 'lastCollectedAt'],
    ['lastUsableAt', 'lastCollectedAt'],
  ] as const) {
    if (occursAfter(meta[earlier], meta[later])) errors.push(`meta: ${earlier} is after ${later}`);
  }

  const results = collector.sourceResults.filter(isRecord) as typeof collector.sourceResults;
  const covered = results.filter((result) => result.coverageEligible !== false);
  const succeeded = covered.filter((result) => result.status === 'success').length;
  const failed = covered.filter((result) => result.status === 'error').length;
  const expectedCounts = {
    dueSourceCount: succeeded + failed,
    successfulSourceCount: succeeded,
    failedSourceCount: failed,
    skippedSourceCount: results.filter((result) => result.status === 'skipped').length,
  };
  for (const [name, expected] of Object.entries(expectedCounts)) {
    if (collector[name as keyof typeof expectedCounts] !== expected)
      errors.push(`meta: ${name} does not match source results`);
  }

  collector.sourceResults.forEach((result, index) => {
    const label = `meta:sourceResults[${index}]`;
    errors.push(...schemaErrors(sourceResult, result, label));
    if (!isRecord(result)) return;
    const { failureClass, failedUrl } = result;
    if (result.status === 'error' && !isNonEmptyString(result.error))
      errors.push(`${label}: failed result requires an error`);
    if (result.status !== 'error' && (failureClass !== undefined || failedUrl !== undefined))
      errors.push(`${label}: failure fields require a failed result`);
    else if ((failureClass === undefined) !== (failedUrl === undefined))
      errors.push(`${label}: failureClass and failedUrl must appear together`);
    if (!Array.isArray(result.skippedLinked)) return;
    result.skippedLinked.forEach((skipped, position) => {
      const skippedLabel = `${label}: skippedLinked[${position}]`;
      errors.push(...schemaErrors(skippedLink, skipped, skippedLabel));
      if (skipped?.because === 'decided_block' && !isNonEmptyString(skipped.decidedBy))
        errors.push(`${skippedLabel}: requires decidedBy`);
    });
  });

  const warnings = collector.health === 'healthy'
    ? []
    : [
        `meta: latest collection health is ${collector.health} (${collector.successfulSourceCount}/${collector.dueSourceCount} due sources successful)`,
      ];
  return { errors, warnings };
}
