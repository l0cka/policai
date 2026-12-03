import {
  CLAUSE_KINDS,
  REPRODUCTION_TIERS,
  type ChunkDiffsFile,
  type ChunkReuseOverride,
  type ChunksManifest,
} from '@/lib/chunks/types';
import { resolveChunkReproductionTier } from '@/lib/chunks/licence';
import {
  SHA256,
  isCalendarDateString,
  isNonEmptyString,
  isOneOf,
  isRecord,
  isTimestampString,
  type ValidationReport,
} from '@/lib/validate/primitives';
import type { SiteReuse } from '@/lib/watch-coverage/site-reuse';
import type { Policy } from '@/types';

export function validateChunkReuseOverrides(
  raw: unknown,
  policies: readonly Policy[],
): ValidationReport {
  if (!Array.isArray(raw)) {
    return {
      errors: ['chunk-reuse-overrides: root value must be an array'],
      warnings: [],
    };
  }
  const errors: string[] = [];
  const warnings: string[] = [];
  const policyIds = new Set(policies.map((policy) => policy.id));

  raw.forEach((item, index) => {
    const label = `chunk-reuse-overrides[${index}]`;
    if (!isRecord(item)) {
      errors.push(`${label}: entry must be an object`);
      return;
    }
    const override = item as unknown as ChunkReuseOverride;
    if (!isRecord(override.match)) {
      errors.push(`${label}: match must be an object`);
    } else {
      const hasPolicy = isNonEmptyString(override.match.policyId);
      const hasHost = isNonEmptyString(override.match.host);
      if (!hasPolicy && !hasHost) {
        errors.push(`${label}: match must specify policyId or host`);
      }
      if (hasPolicy && !policyIds.has(override.match.policyId!)) {
        errors.push(`${label}: policyId ${override.match.policyId} does not exist`);
      }
    }
    if (typeof override.allowVerbatim !== 'boolean') {
      errors.push(`${label}: allowVerbatim must be a boolean`);
    }
    if (!isNonEmptyString(override.licenceLabel)) {
      errors.push(`${label}: licenceLabel is required`);
    }
    if (
      !isNonEmptyString(override.licenceUrl) ||
      !override.licenceUrl.startsWith('https://')
    ) {
      errors.push(`${label}: licenceUrl must be an https URL`);
    }
    if (!isNonEmptyString(override.rationale)) {
      errors.push(`${label}: rationale is required`);
    }
    if (!isNonEmptyString(override.approvedBy)) {
      errors.push(`${label}: approvedBy is required`);
    }
    if (!isCalendarDateString(override.approvedAt)) {
      errors.push(`${label}: approvedAt must be YYYY-MM-DD`);
    }
  });

  return { errors, warnings };
}

export function validateChunksManifest(
  raw: unknown,
  policies: readonly Policy[],
  siteReuse: readonly SiteReuse[],
  overrides: readonly ChunkReuseOverride[],
): ValidationReport {
  if (!isRecord(raw)) {
    return {
      errors: ['chunks-manifest: root value must be an object'],
      warnings: [],
    };
  }
  const errors: string[] = [];
  const warnings: string[] = [];
  const manifest = raw as unknown as ChunksManifest;

  if (manifest.schemaVersion !== 1) {
    errors.push('chunks-manifest: schemaVersion must be 1');
  }
  if (!isTimestampString(manifest.generatedAt)) {
    errors.push('chunks-manifest: generatedAt must be an ISO timestamp');
  }
  if (!isNonEmptyString(manifest.embeddingModel)) {
    errors.push('chunks-manifest: embeddingModel is required');
  }
  if (
    !Number.isInteger(manifest.embeddingDimensions) ||
    manifest.embeddingDimensions <= 0
  ) {
    errors.push('chunks-manifest: embeddingDimensions must be a positive integer');
  }
  if (!Array.isArray(manifest.entries)) {
    errors.push('chunks-manifest: entries must be an array');
    return { errors, warnings };
  }

  const policiesById = new Map(policies.map((policy) => [policy.id, policy]));
  const seenPolicies = new Set<string>();

  manifest.entries.forEach((entry, index) => {
    const label = isRecord(entry) && isNonEmptyString(entry.policyId)
      ? `chunks-manifest:${entry.policyId}`
      : `chunks-manifest[${index}]`;
    if (!isRecord(entry)) {
      errors.push(`${label}: entry must be an object`);
      return;
    }
    const policy = policiesById.get(entry.policyId);
    if (!isNonEmptyString(entry.policyId) || !policy) {
      errors.push(`${label}: policyId must match a policy record`);
    } else if (seenPolicies.has(entry.policyId)) {
      errors.push(`${label}: duplicate policyId`);
    } else {
      seenPolicies.add(entry.policyId);
    }

    if (!SHA256.test(entry.sourceContentHash)) {
      errors.push(`${label}: sourceContentHash must be SHA-256`);
    } else if (
      policy?.verification?.source?.contentHash &&
      policy.verification.source.contentHash !== entry.sourceContentHash
    ) {
      warnings.push(
        `${label}: sourceContentHash differs from current verified policy source (re-chunk due)`,
      );
    }

    if (!isOneOf(REPRODUCTION_TIERS, entry.reproductionTier)) {
      errors.push(`${label}: invalid reproductionTier`);
    } else if (policy) {
      const sourceUrl = policy.verification?.source?.url || policy.sourceUrl;
      const expected = resolveChunkReproductionTier({
        policyId: policy.id,
        sourceUrl,
        siteReuse,
        overrides,
      });
      if (
        entry.reproductionTier === 'verbatim_full' &&
        expected.tier !== 'verbatim_full'
      ) {
        errors.push(
          `${label}: verbatim_full is not permitted by site-reuse or chunk-reuse-overrides (${expected.reason})`,
        );
      }
    }

    if (!isNonEmptyString(entry.licenceLabel)) {
      errors.push(`${label}: licenceLabel is required`);
    }
    if (!Number.isInteger(entry.chunkCount) || entry.chunkCount < 0) {
      errors.push(`${label}: chunkCount must be a non-negative integer`);
    }
    if (!isTimestampString(entry.generatedAt)) {
      errors.push(`${label}: generatedAt must be an ISO timestamp`);
    }
    if (!Array.isArray(entry.outline)) {
      errors.push(`${label}: outline must be an array`);
    } else {
      if (entry.outline.length !== entry.chunkCount) {
        errors.push(`${label}: outline length must equal chunkCount`);
      }
      entry.outline.forEach((outlineItem, outlineIdx) => {
        if (!isRecord(outlineItem)) {
          errors.push(`${label}: outline[${outlineIdx}] must be an object`);
          return;
        }
        if (!isNonEmptyString(outlineItem.chunkId)) {
          errors.push(`${label}: outline[${outlineIdx}] missing chunkId`);
        }
        if (!isNonEmptyString(outlineItem.anchorSlug)) {
          errors.push(`${label}: outline[${outlineIdx}] missing anchorSlug`);
        }
        if (!isNonEmptyString(outlineItem.locator)) {
          errors.push(`${label}: outline[${outlineIdx}] missing locator`);
        }
        if (
          !Array.isArray(outlineItem.headingPath) ||
          outlineItem.headingPath.some((item) => !isNonEmptyString(item))
        ) {
          errors.push(`${label}: outline[${outlineIdx}] invalid headingPath`);
        }
        if (!isOneOf(CLAUSE_KINDS, outlineItem.clauseKind)) {
          errors.push(`${label}: outline[${outlineIdx}] invalid clauseKind`);
        }
      });
    }
  });

  return { errors, warnings };
}

export function validateChunkDiffs(
  raw: unknown,
  policies: readonly Policy[],
): ValidationReport {
  if (!isRecord(raw)) {
    return {
      errors: ['chunk-diffs: root value must be an object'],
      warnings: [],
    };
  }
  const errors: string[] = [];
  const warnings: string[] = [];
  const file = raw as unknown as ChunkDiffsFile;
  if (file.schemaVersion !== 1) {
    errors.push('chunk-diffs: schemaVersion must be 1');
  }
  if (!isTimestampString(file.generatedAt)) {
    errors.push('chunk-diffs: generatedAt must be an ISO timestamp');
  }
  if (!isRecord(file.diffs)) {
    errors.push('chunk-diffs: diffs must be an object');
    return { errors, warnings };
  }

  const policyIds = new Set(policies.map((policy) => policy.id));
  for (const [policyId, diff] of Object.entries(file.diffs)) {
    const label = `chunk-diffs:${policyId}`;
    if (!policyIds.has(policyId)) {
      errors.push(`${label}: policyId does not exist`);
    }
    if (!isRecord(diff)) {
      errors.push(`${label}: diff entry must be an object`);
      continue;
    }
    if (!SHA256.test(diff.previousSourceHash)) {
      errors.push(`${label}: previousSourceHash must be SHA-256`);
    }
    if (!SHA256.test(diff.newSourceHash)) {
      errors.push(`${label}: newSourceHash must be SHA-256`);
    }
    if (!isTimestampString(diff.generatedAt)) {
      errors.push(`${label}: generatedAt must be an ISO timestamp`);
    }
    for (const bucket of ['added', 'removed', 'modified'] as const) {
      if (!Array.isArray(diff[bucket])) {
        errors.push(`${label}: ${bucket} must be an array`);
      }
    }
  }

  return { errors, warnings };
}
