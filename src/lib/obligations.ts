import type { PolicyChunkDiff } from '@/lib/chunks/types';
import { policyRevisionHash, revisionHash } from '@/lib/policy-revision';
import type { RuleScope } from '@/lib/rule-finder/scope';
import { sourceUrlsEqual } from '@/lib/source-url';
import type { ThemeId } from '@/lib/themes';
import {
  COURT_REQUIREMENT_MODALITIES,
  type CourtRequirement,
  type Jurisdiction,
  type Policy,
  type PolicyStatus,
  type PolicyType,
} from '@/types';

export const OBLIGATION_DOMAINS = [
  'court',
  'privacy',
  'government',
  'safety',
  'sector',
] as const;

export type ObligationDomain = (typeof OBLIGATION_DOMAINS)[number];

export const OBLIGATION_MODALITIES = [
  ...COURT_REQUIREMENT_MODALITIES,
  'prohibited',
] as const;

export type ObligationModality = (typeof OBLIGATION_MODALITIES)[number];

export const OBLIGATION_STATUSES = [
  'pending_review',
  'verified',
  'rejected',
] as const;

export type ObligationStatus = (typeof OBLIGATION_STATUSES)[number];

export interface InstrumentObligation {
  id: string;
  policyId: string;
  domain: ObligationDomain;
  actor: string;
  modality: ObligationModality;
  action: string;
  conditions: string[];
  exceptions: string[];
  topics: string[];
  source: {
    url: string;
    contentHash: string;
    locator: string;
    quote: string;
  };
  extraction: {
    method: 'ai' | 'manual';
    extractedAt: string;
    extractedBy: string;
  };
  verification: {
    status: ObligationStatus;
    reviewedAt?: string;
    reviewedBy?: string;
    notes?: string;
  };
}

export interface PublicObligation {
  id: string;
  policyId: string;
  domain: ObligationDomain;
  actor: string;
  modality: ObligationModality;
  action: string;
  conditions: string[];
  exceptions: string[];
  topics: string[];
  source: {
    url: string;
    contentHash: string;
    locator: string;
    quote: string;
  };
  reviewedAt?: string;
}

export interface AuditCatalogPolicy {
  id: string;
  title: string;
  jurisdiction: Jurisdiction;
  type: PolicyType;
  status: PolicyStatus;
  themes: ThemeId[];
  sourceUrl: string;
  checkedAt?: string;
  revisionHash: string;
  sourceContentHash: string;
}

export interface AuditCatalog {
  catalogVersion: string;
  generatedAt: string;
  policies: AuditCatalogPolicy[];
  ruleScopes: RuleScope[];
  obligations: PublicObligation[];
  chunkDiffs?: Record<string, PolicyChunkDiff>;
}

export function courtRequirementToObligation(
  requirement: CourtRequirement,
): InstrumentObligation {
  return {
    id: requirement.id,
    policyId: requirement.policyId,
    domain: 'court',
    actor: requirement.actor,
    modality: requirement.modality,
    action: requirement.action,
    conditions: requirement.conditions,
    exceptions: requirement.exceptions,
    topics: requirement.topics,
    source: requirement.source,
    extraction: requirement.extraction,
    verification: requirement.verification,
  };
}

function toPublicObligation(obligation: InstrumentObligation): PublicObligation {
  return {
    id: obligation.id,
    policyId: obligation.policyId,
    domain: obligation.domain,
    actor: obligation.actor,
    modality: obligation.modality,
    action: obligation.action,
    conditions: obligation.conditions,
    exceptions: obligation.exceptions,
    topics: obligation.topics,
    source: obligation.source,
    ...(obligation.verification.reviewedAt
      ? { reviewedAt: obligation.verification.reviewedAt }
      : {}),
  };
}

export function buildAuditCatalog(input: {
  policies: readonly Policy[];
  ruleScopes: readonly RuleScope[];
  courtRequirements: readonly CourtRequirement[];
  obligations: readonly InstrumentObligation[];
  chunkDiffs?: Readonly<Record<string, PolicyChunkDiff>>;
  generatedAt?: string;
}): AuditCatalog {
  const publicPolicies: AuditCatalogPolicy[] = input.policies
    .filter((policy) => Boolean(policy.verification?.source?.contentHash))
    .map((policy) => ({
      id: policy.id,
      title: policy.title,
      jurisdiction: policy.jurisdiction,
      type: policy.type,
      status: policy.status,
      themes: [...policy.themes],
      sourceUrl: policy.verification.source.url || policy.sourceUrl,
      ...(policy.verification.checkedAt
        ? { checkedAt: policy.verification.checkedAt }
        : {}),
      revisionHash: policyRevisionHash(policy),
      sourceContentHash: policy.verification.source.contentHash as string,
    }))
    .sort((left, right) => left.id.localeCompare(right.id));

  const policyById = new Map(publicPolicies.map((policy) => [policy.id, policy]));

  const reviewedScopes = input.ruleScopes
    .filter(
      (scope) =>
        scope.review.status === 'reviewed' && policyById.has(scope.policyId),
    )
    .sort((left, right) => left.policyId.localeCompare(right.policyId));

  const allCandidates: InstrumentObligation[] = [
    ...input.courtRequirements.map(courtRequirementToObligation),
    ...input.obligations,
  ];

  const verifiedObligations = allCandidates
    .filter((obligation) => {
      if (obligation.verification.status !== 'verified') return false;
      const policy = policyById.get(obligation.policyId);
      if (!policy) return false;
      return (
        policy.sourceContentHash === obligation.source.contentHash &&
        sourceUrlsEqual(policy.sourceUrl, obligation.source.url)
      );
    })
    .map(toPublicObligation)
    .sort(
      (left, right) =>
        left.policyId.localeCompare(right.policyId) ||
        left.id.localeCompare(right.id),
    );

  const publicChunkDiffs: Record<string, PolicyChunkDiff> = {};
  if (input.chunkDiffs) {
    for (const policyId of Object.keys(input.chunkDiffs).sort()) {
      const policy = policyById.get(policyId);
      const diff = input.chunkDiffs[policyId];
      if (!policy || !diff) continue;
      if (diff.newSourceHash !== policy.sourceContentHash) continue;
      publicChunkDiffs[policyId] = diff;
    }
  }
  const hasChunkDiffs = Object.keys(publicChunkDiffs).length > 0;

  const catalogVersion = revisionHash({
    policies: publicPolicies,
    ruleScopes: reviewedScopes,
    obligations: verifiedObligations,
    ...(hasChunkDiffs ? { chunkDiffs: publicChunkDiffs } : {}),
  });

  return {
    catalogVersion,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    policies: publicPolicies,
    ruleScopes: reviewedScopes,
    obligations: verifiedObligations,
    ...(hasChunkDiffs ? { chunkDiffs: publicChunkDiffs } : {}),
  };
}
