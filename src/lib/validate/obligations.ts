import {
  OBLIGATION_DOMAINS,
  OBLIGATION_MODALITIES,
  OBLIGATION_STATUSES,
  type InstrumentObligation,
} from '@/lib/obligations';
import { isAllowedSourceHost, sourceUrlsEqual } from '@/lib/source-url';
import {
  SHA256,
  isNonEmptyString,
  isOneOf,
  isRecord,
  isTimestampString,
  type ValidationReport,
} from '@/lib/validate/primitives';
import type { Policy } from '@/types';

export function validateObligations(
  raw: unknown,
  policies: readonly Policy[],
): ValidationReport {
  if (!Array.isArray(raw)) {
    return {
      errors: ['obligations: root value must be an array'],
      warnings: [],
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  const policiesById = new Map(policies.map((policy) => [policy.id, policy]));
  let pendingCount = 0;

  raw.forEach((candidate, index) => {
    if (!isRecord(candidate)) {
      errors.push(`obligations[${index}]: obligation must be an object`);
      return;
    }
    const obligation = candidate as unknown as InstrumentObligation;
    const label = isNonEmptyString(obligation.id)
      ? obligation.id
      : `obligations[${index}]`;
    const status = isRecord(obligation.verification)
      ? obligation.verification.status
      : undefined;

    if (!isNonEmptyString(obligation.id)) errors.push(`${label}: missing id`);
    else if (ids.has(obligation.id)) errors.push(`${label}: duplicate id`);
    else ids.add(obligation.id);

    const policy = policiesById.get(obligation.policyId);
    if (!isNonEmptyString(obligation.policyId) || !policy) {
      errors.push(`${label}: policyId must match a policy record`);
    }
    if (!isOneOf(OBLIGATION_DOMAINS, obligation.domain)) {
      errors.push(`${label}: invalid domain`);
    }
    if (!isNonEmptyString(obligation.actor)) {
      errors.push(`${label}: missing actor`);
    }
    if (!isOneOf(OBLIGATION_MODALITIES, obligation.modality)) {
      errors.push(`${label}: invalid modality`);
    }
    if (!isNonEmptyString(obligation.action)) {
      errors.push(`${label}: missing action`);
    }
    for (const field of ['conditions', 'exceptions', 'topics'] as const) {
      if (
        !Array.isArray(obligation[field]) ||
        obligation[field].some((value) => !isNonEmptyString(value))
      ) {
        errors.push(`${label}: ${field} must contain non-empty strings`);
      }
    }

    if (!isRecord(obligation.source)) {
      errors.push(`${label}: source evidence must be an object`);
    } else {
      if (!isAllowedSourceHost(obligation.source.url)) {
        errors.push(`${label}: source URL must be an allowed official host`);
      }
      const policyUrls = policy
        ? [
            policy.sourceUrl,
            policy.verification?.source?.url,
            policy.verification?.source?.finalUrl,
          ].filter(isNonEmptyString)
        : [];
      if (
        policyUrls.length > 0 &&
        !policyUrls.some((url) => sourceUrlsEqual(url, obligation.source.url))
      ) {
        if (status === 'verified') {
          errors.push(`${label}: source URL must match the policy source evidence`);
        } else if (status === 'pending_review') {
          warnings.push(`${label}: source URL differs from the current policy evidence`);
        }
      }
      if (!SHA256.test(obligation.source.contentHash)) {
        errors.push(`${label}: source contentHash must be SHA-256`);
      } else if (
        policy?.verification?.source?.contentHash !== obligation.source.contentHash
      ) {
        if (status === 'verified') {
          errors.push(`${label}: source contentHash must match the verified policy source`);
        } else if (status === 'pending_review') {
          warnings.push(`${label}: source contentHash differs from the current policy evidence`);
        }
      }
      if (!isNonEmptyString(obligation.source.locator)) {
        errors.push(`${label}: source locator is required`);
      }
      if (!isNonEmptyString(obligation.source.quote)) {
        errors.push(`${label}: source quote is required`);
      }
    }

    if (!isRecord(obligation.extraction)) {
      errors.push(`${label}: extraction metadata must be an object`);
    } else {
      if (!isOneOf(['ai', 'manual'] as const, obligation.extraction.method)) {
        errors.push(`${label}: invalid extraction method`);
      }
      if (!isTimestampString(obligation.extraction.extractedAt)) {
        errors.push(`${label}: invalid extraction timestamp`);
      }
      if (!isNonEmptyString(obligation.extraction.extractedBy)) {
        errors.push(`${label}: missing extractedBy`);
      }
    }

    if (!isRecord(obligation.verification)) {
      errors.push(`${label}: verification metadata must be an object`);
    } else {
      if (!isOneOf(OBLIGATION_STATUSES, obligation.verification.status)) {
        errors.push(`${label}: invalid verification status`);
      }
      if (obligation.verification.status === 'pending_review') {
        pendingCount++;
      } else {
        if (!isTimestampString(obligation.verification.reviewedAt)) {
          errors.push(`${label}: reviewedAt is required once decided`);
        }
        if (!isNonEmptyString(obligation.verification.reviewedBy)) {
          errors.push(`${label}: reviewedBy is required once decided`);
        }
      }
    }
  });

  if (pendingCount > 0) {
    warnings.push(
      `obligations: ${pendingCount} extracted obligations await editorial review and are withheld from public reads`,
    );
  }

  return { errors, warnings };
}
