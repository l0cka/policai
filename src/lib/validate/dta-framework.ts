import type { Policy, RecordVerification } from '@/types';
import { isAllowedSourceHost } from '@/lib/source-url';
import {
  dateOnly,
  isCalendarDateString,
  isNonEmptyString,
  isOneOf,
  isRecord,
  type ValidationReport,
} from './primitives';
import { validateCanonicalSourceUrl, validateVerification } from './verification';

export function validatePolicyFrameworkArtifact(
  artifact: Record<string, unknown>,
  policies: Policy[],
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const label = 'dta-ai-policy-framework';
  const relatedPolicyId = artifact.relatedPolicyId;
  const relatedPolicy =
    typeof relatedPolicyId === 'string'
      ? policies.find((policy) => policy.id === relatedPolicyId)
      : undefined;

  if (!isNonEmptyString(artifact.id)) errors.push(`${label}: missing id`);
  if (!isNonEmptyString(artifact.title))
    errors.push(`${label}: missing title`);
  if (!isNonEmptyString(artifact.version))
    errors.push(`${label}: missing version`);
  if (!isNonEmptyString(artifact.authority))
    errors.push(`${label}: missing authority`);
  if (!isNonEmptyString(artifact.sourceUrl))
    errors.push(`${label}: missing sourceUrl`);
  if (!isCalendarDateString(artifact.effectiveDate))
    errors.push(`${label}: invalid effectiveDate`);
  if (!isCalendarDateString(artifact.lastUpdated))
    errors.push(`${label}: invalid lastUpdated`);
  if (!Array.isArray(artifact.pillars) || artifact.pillars.length === 0) {
    errors.push(`${label}: pillars must be a non-empty array`);
  } else {
    const pillarIds = new Set<string>();
    artifact.pillars.forEach((candidate, pillarIndex) => {
      const pillarLabel = `${label}: pillars[${pillarIndex}]`;
      if (!isRecord(candidate)) {
        errors.push(`${pillarLabel} must be an object`);
        return;
      }
      for (const field of ['id', 'title', 'icon', 'color', 'description'] as const) {
        if (!isNonEmptyString(candidate[field])) {
          errors.push(`${pillarLabel}.${field} must be a non-empty string`);
        }
      }
      if (isNonEmptyString(candidate.id)) {
        if (pillarIds.has(candidate.id)) {
          errors.push(`${pillarLabel}.id must be unique`);
        }
        pillarIds.add(candidate.id);
      }
      if (
        !Array.isArray(candidate.principles) ||
        candidate.principles.length === 0 ||
        candidate.principles.some((value) => !isNonEmptyString(value))
      ) {
        errors.push(
          `${pillarLabel}.principles must be a non-empty string array`,
        );
      }
      if (
        !Array.isArray(candidate.requirements) ||
        candidate.requirements.length === 0
      ) {
        errors.push(
          `${pillarLabel}.requirements must be a non-empty array`,
        );
      } else {
        const requirementIds = new Set<string>();
        candidate.requirements.forEach((requirement, requirementIndex) => {
          const requirementLabel =
            `${pillarLabel}.requirements[${requirementIndex}]`;
          if (!isRecord(requirement)) {
            errors.push(`${requirementLabel} must be an object`);
            return;
          }
          for (const field of ['id', 'title', 'description'] as const) {
            if (!isNonEmptyString(requirement[field])) {
              errors.push(
                `${requirementLabel}.${field} must be a non-empty string`,
              );
            }
          }
          if (isNonEmptyString(requirement.id)) {
            if (requirementIds.has(requirement.id)) {
              errors.push(`${requirementLabel}.id must be unique within its pillar`);
            }
            requirementIds.add(requirement.id);
          }
          if (
            !isOneOf(
              ['mandatory', 'recommended', 'consideration'] as const,
              requirement.type,
            )
          ) {
            errors.push(`${requirementLabel}.type is invalid`);
          }
          if (
            requirement.deadline !== null &&
            !isNonEmptyString(requirement.deadline)
          ) {
            errors.push(
              `${requirementLabel}.deadline must be null or a non-empty string`,
            );
          }
          if (
            !Array.isArray(requirement.details) ||
            requirement.details.length === 0 ||
            requirement.details.some((value) => !isNonEmptyString(value))
          ) {
            errors.push(
              `${requirementLabel}.details must be a non-empty string array`,
            );
          }
        });
      }
    });
  }
  if (!Array.isArray(artifact.policyAims) || artifact.policyAims.length === 0) {
    errors.push(`${label}: policyAims must be a non-empty array`);
  } else {
    const aimIds = new Set<string>();
    artifact.policyAims.forEach((candidate, aimIndex) => {
      const aimLabel = `${label}: policyAims[${aimIndex}]`;
      if (!isRecord(candidate)) {
        errors.push(`${aimLabel} must be an object`);
        return;
      }
      for (const field of ['id', 'title', 'icon', 'color', 'description'] as const) {
        if (!isNonEmptyString(candidate[field])) {
          errors.push(`${aimLabel}.${field} must be a non-empty string`);
        }
      }
      if (isNonEmptyString(candidate.id)) {
        if (aimIds.has(candidate.id)) errors.push(`${aimLabel}.id must be unique`);
        aimIds.add(candidate.id);
      }
      if (
        !Array.isArray(candidate.outcomes) ||
        candidate.outcomes.length === 0 ||
        candidate.outcomes.some((value) => !isNonEmptyString(value))
      ) {
        errors.push(`${aimLabel}.outcomes must be a non-empty string array`);
      }
    });
  }
  if (
    !Array.isArray(artifact.inScopeCriteria) ||
    artifact.inScopeCriteria.length === 0
  ) {
    errors.push(`${label}: inScopeCriteria must be a non-empty array`);
  } else {
    const criteriaIds = new Set<string>();
    artifact.inScopeCriteria.forEach((candidate, criteriaIndex) => {
      const criteriaLabel = `${label}: inScopeCriteria[${criteriaIndex}]`;
      if (!isRecord(candidate)) {
        errors.push(`${criteriaLabel} must be an object`);
        return;
      }
      if (!isNonEmptyString(candidate.id)) {
        errors.push(`${criteriaLabel}.id must be a non-empty string`);
      } else {
        if (criteriaIds.has(candidate.id)) {
          errors.push(`${criteriaLabel}.id must be unique`);
        }
        criteriaIds.add(candidate.id);
      }
      if (!isNonEmptyString(candidate.description)) {
        errors.push(`${criteriaLabel}.description must be a non-empty string`);
      }
      if (
        !Array.isArray(candidate.applicableTo) ||
        candidate.applicableTo.length === 0 ||
        candidate.applicableTo.some((value) => !isNonEmptyString(value))
      ) {
        errors.push(
          `${criteriaLabel}.applicableTo must be a non-empty string array`,
        );
      }
    });
  }
  if (
    !Array.isArray(artifact.riskAreas) ||
    artifact.riskAreas.length === 0 ||
    artifact.riskAreas.some((value) => !isNonEmptyString(value))
  ) {
    errors.push(`${label}: riskAreas must be a non-empty string array`);
  }
  const classification = artifact.useClassification;
  if (!isRecord(classification)) {
    errors.push(`${label}: useClassification must be an object`);
  } else {
    if (!isNonEmptyString(classification.sourceUrl)) {
      errors.push(`${label}: useClassification.sourceUrl must be a non-empty string`);
    } else {
      if (!isAllowedSourceHost(classification.sourceUrl)) {
        errors.push(
          `${label}: useClassification.sourceUrl not an allowed https government host (${classification.sourceUrl})`,
        );
      }
      validateCanonicalSourceUrl(
        `${label}: useClassification.sourceUrl`,
        classification.sourceUrl,
        errors,
      );
    }
    if (
      !Array.isArray(classification.requiredIn) ||
      classification.requiredIn.length === 0 ||
      classification.requiredIn.some((value) => !isNonEmptyString(value))
    ) {
      errors.push(`${label}: useClassification.requiredIn must be a non-empty string array`);
    }
    for (const listName of ['usagePatterns', 'domains'] as const) {
      const listLabel = `${label}: useClassification.${listName}`;
      const list = classification[listName];
      if (!Array.isArray(list) || list.length === 0) {
        errors.push(`${listLabel} must be a non-empty array`);
        continue;
      }
      const ids = new Set<string>();
      list.forEach((candidate, index) => {
        const itemLabel = `${listLabel}[${index}]`;
        if (!isRecord(candidate)) {
          errors.push(`${itemLabel} must be an object`);
          return;
        }
        for (const field of ['id', 'title', 'description', 'examples'] as const) {
          if (!isNonEmptyString(candidate[field])) {
            errors.push(`${itemLabel}.${field} must be a non-empty string`);
          }
        }
        if (isNonEmptyString(candidate.id)) {
          if (ids.has(candidate.id)) errors.push(`${itemLabel}.id must be unique`);
          ids.add(candidate.id);
        }
      });
    }
  }
  if (!relatedPolicy) {
    errors.push(`${label}: relatedPolicyId does not match a policy`);
  } else {
    if (artifact.title !== relatedPolicy.title)
      errors.push(`${label}: title must match the related policy`);
    if (artifact.sourceUrl !== relatedPolicy.sourceUrl)
      errors.push(`${label}: sourceUrl must match the related policy`);
    if (
      dateOnly(artifact.effectiveDate as string) !==
      dateOnly(relatedPolicy.effectiveDate)
    ) {
      errors.push(`${label}: effectiveDate must match the related policy`);
    }
    const artifactVerification =
      artifact.verification as RecordVerification | undefined;
    const artifactCheckedAt = new Date(
      artifactVerification?.checkedAt ?? '',
    ).getTime();
    const policyCheckedAt = new Date(
      relatedPolicy.verification.checkedAt ?? '',
    ).getTime();
    if (
      Number.isFinite(artifactCheckedAt) &&
      Number.isFinite(policyCheckedAt) &&
      artifactCheckedAt < policyCheckedAt
    ) {
      errors.push(
        `${label}: verification must not predate the related policy verification`,
      );
    }
    const artifactHash = artifactVerification?.source?.contentHash;
    const policyHash = relatedPolicy.verification.source.contentHash;
    if (artifactHash && policyHash && artifactHash !== policyHash) {
      errors.push(
        `${label}: verification contentHash must match the related policy`,
      );
    }
  }

  const verificationReport = validateVerification(
    label,
    String(artifact.sourceUrl ?? ''),
    artifact.verification as RecordVerification | undefined,
  );
  errors.push(...verificationReport.errors);
  warnings.push(...verificationReport.warnings);
  return { errors, warnings };
}
