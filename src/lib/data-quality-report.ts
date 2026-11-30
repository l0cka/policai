import { summaryRepeatsDescription } from '@/lib/policy-summary';
import type { RuleScope } from '@/lib/rule-finder/scope';
import { isPubliclyEstablished } from '@/lib/verification';
import type { Body } from '@/lib/watch-coverage/bodies';
import type { SiteReuse } from '@/lib/watch-coverage/site-reuse';
import type { CourtRequirement, Policy, SourceReview } from '@/types';

export interface DataQualityInput {
  policies: readonly Policy[];
  ruleScopes: readonly RuleScope[];
  courtRequirements: readonly CourtRequirement[];
  sourceReviews: readonly SourceReview[];
  bodies: readonly Body[];
  siteReuse: readonly SiteReuse[];
}

export interface DataQualityReport {
  activePolicies: number;
  withheldPolicyIds: string[];
  duplicateSummaryPolicyIds: string[];
  unscopedPolicyIds: string[];
  draftRuleScopePolicyIds: string[];
  driftedCourtRequirementsByPolicy: Record<string, number>;
  driftedCourtRequirementCount: number;
  pendingSourceReviewCount: number;
  missingSiteReuseHosts: string[];
}

export function buildDataQualityReport(input: DataQualityInput): DataQualityReport {
  const activePolicies = input.policies.filter((policy) => policy.status !== 'trashed');
  const policyById = new Map(activePolicies.map((policy) => [policy.id, policy]));

  const withheldPolicyIds = activePolicies
    .filter((policy) => !isPubliclyEstablished(policy.verification))
    .map((policy) => policy.id);

  const duplicateSummaryPolicyIds = activePolicies
    .filter((policy) => summaryRepeatsDescription(policy))
    .map((policy) => policy.id);

  const scopedIds = new Set(input.ruleScopes.map((entry) => entry.policyId));
  const unscopedPolicyIds = activePolicies
    .filter((policy) => !scopedIds.has(policy.id))
    .map((policy) => policy.id);

  const draftRuleScopePolicyIds = input.ruleScopes
    .filter((entry) => entry.review.status === 'draft')
    .map((entry) => entry.policyId);

  const driftedCourtRequirementsByPolicy: Record<string, number> = {};
  let driftedCourtRequirementCount = 0;
  for (const requirement of input.courtRequirements) {
    const policy = policyById.get(requirement.policyId);
    const policyHash = policy?.verification?.source.contentHash;
    if (policyHash && requirement.source.contentHash !== policyHash) {
      driftedCourtRequirementsByPolicy[requirement.policyId] =
        (driftedCourtRequirementsByPolicy[requirement.policyId] ?? 0) + 1;
      driftedCourtRequirementCount++;
    }
  }

  const pendingSourceReviewCount = input.sourceReviews.filter(
    (review) => review.status === 'pending_review',
  ).length;

  const recordedHosts = new Set(input.siteReuse.map((entry) => entry.host));
  const bodyHosts = new Set(input.bodies.flatMap((body) => body.hosts));
  const missingSiteReuseHosts = Array.from(bodyHosts)
    .filter((host) => !recordedHosts.has(host))
    .sort();

  return {
    activePolicies: activePolicies.length,
    withheldPolicyIds,
    duplicateSummaryPolicyIds,
    unscopedPolicyIds,
    draftRuleScopePolicyIds,
    driftedCourtRequirementsByPolicy,
    driftedCourtRequirementCount,
    pendingSourceReviewCount,
    missingSiteReuseHosts,
  };
}

export function formatDataQualityReport(report: DataQualityReport): string {
  const lines: string[] = [
    `Policai data quality backlog (${report.activePolicies} active policies)`,
    '',
    `- Withheld / unverified policies: ${report.withheldPolicyIds.length}`,
    ...(report.withheldPolicyIds.length > 0
      ? [`  ${report.withheldPolicyIds.join(', ')}`]
      : []),
    `- Duplicate aiSummary (repeats description): ${report.duplicateSummaryPolicyIds.length}`,
    ...(report.duplicateSummaryPolicyIds.length > 0
      ? [`  ${report.duplicateSummaryPolicyIds.join(', ')}`]
      : []),
    `- Rule Finder unscoped policies: ${report.unscopedPolicyIds.length} (${report.draftRuleScopePolicyIds.length} draft awaiting review)`,
    ...(report.unscopedPolicyIds.length > 0
      ? [`  unscoped: ${report.unscopedPolicyIds.join(', ')}`]
      : []),
    ...(report.draftRuleScopePolicyIds.length > 0
      ? [`  drafts: ${report.draftRuleScopePolicyIds.join(', ')}`]
      : []),
    `- Drifted court requirements (contentHash mismatch): ${report.driftedCourtRequirementCount}`,
    ...Object.entries(report.driftedCourtRequirementsByPolicy).map(
      ([policyId, count]) => `  ${policyId}: ${count}`,
    ),
    `- Pending source reviews: ${report.pendingSourceReviewCount}`,
    `- Body hosts missing site-reuse terms: ${report.missingSiteReuseHosts.length}`,
    ...(report.missingSiteReuseHosts.length > 0
      ? [`  ${report.missingSiteReuseHosts.join(', ')}`]
      : []),
  ];
  return lines.join('\n');
}
