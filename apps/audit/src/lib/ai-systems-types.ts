import type { DriftEventRecord, ObligationResponseRecord } from './workspace';

export const AI_SYSTEM_DEPLOYMENT_STATUSES = [
  'planned',
  'pilot',
  'production',
  'retired',
] as const;

export type AiSystemDeploymentStatus = (typeof AI_SYSTEM_DEPLOYMENT_STATUSES)[number];

export const AI_SYSTEM_DEPLOYMENT_STATUS_LABELS: Readonly<
  Record<AiSystemDeploymentStatus, string>
> = {
  planned: 'Planned',
  pilot: 'Pilot',
  production: 'Production',
  retired: 'Retired',
};

export const AI_SYSTEM_RISK_TIERS = ['low', 'medium', 'high', 'critical'] as const;

export type AiSystemRiskTier = (typeof AI_SYSTEM_RISK_TIERS)[number];

export const AI_SYSTEM_RISK_TIER_LABELS: Readonly<Record<AiSystemRiskTier, string>> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

export const AI_SYSTEM_RISK_TIER_ORDER: Readonly<Record<AiSystemRiskTier, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export const AI_SYSTEM_DATA_CLASSIFICATIONS = [
  'public',
  'internal',
  'confidential_client',
  'personal_information',
  'court_restricted',
] as const;

export type AiSystemDataClassification = (typeof AI_SYSTEM_DATA_CLASSIFICATIONS)[number];

export const AI_SYSTEM_DATA_CLASSIFICATION_LABELS: Readonly<
  Record<AiSystemDataClassification, string>
> = {
  public: 'Public',
  internal: 'Internal',
  confidential_client: 'Confidential client',
  personal_information: 'Personal information',
  court_restricted: 'Court-restricted',
};

export interface AiSystemRecord {
  id: string;
  orgId: string;
  assessmentId: string;
  name: string;
  vendor: string;
  modelOrPlatform: string;
  deploymentStatus: AiSystemDeploymentStatus;
  riskTier: AiSystemRiskTier;
  ownerName: string;
  ownerEmail: string;
  dataClassification: AiSystemDataClassification;
  usesAdmApp17: boolean;
  purposeSummary: string;
  linkedObligationIds: string[];
  linkedReviewIds: string[];
  lastReviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiSystemDriftImpact {
  systemId: string;
  openDriftCount: number;
  impactedPolicyIds: string[];
  impactedPolicyTitles: string[];
  impactedObligationIds: string[];
}

export interface AiSystemsSummary {
  total: number;
  inProduction: number;
  pilot: number;
  planned: number;
  retired: number;
  admApp17Count: number;
  driftImpactedCount: number;
  highOrCriticalCount: number;
  byRiskTier: Record<AiSystemRiskTier, number>;
  byDeploymentStatus: Record<AiSystemDeploymentStatus, number>;
}

export interface CreateAiSystemInput {
  name: string;
  vendor: string;
  modelOrPlatform: string;
  deploymentStatus?: AiSystemDeploymentStatus;
  riskTier?: AiSystemRiskTier;
  ownerName?: string;
  ownerEmail?: string;
  dataClassification?: AiSystemDataClassification;
  usesAdmApp17?: boolean;
  purposeSummary?: string;
  linkedObligationIds?: string[];
  linkedReviewIds?: string[];
  lastReviewedAt?: string | null;
}

export interface UpdateAiSystemInput {
  name?: string;
  vendor?: string;
  modelOrPlatform?: string;
  deploymentStatus?: AiSystemDeploymentStatus;
  riskTier?: AiSystemRiskTier;
  ownerName?: string;
  ownerEmail?: string;
  dataClassification?: AiSystemDataClassification;
  usesAdmApp17?: boolean;
  purposeSummary?: string;
  linkedObligationIds?: string[];
  linkedReviewIds?: string[];
  lastReviewedAt?: string | null;
}

export const AI_SYSTEM_LIMITS = {
  nameMin: 2,
  nameMax: 160,
  vendorMin: 1,
  vendorMax: 120,
  modelOrPlatformMax: 160,
  ownerNameMax: 120,
  ownerEmailMax: 254,
  purposeSummaryMax: 2000,
  maxLinkedObligations: 100,
  maxLinkedReviews: 50,
  obligationIdMax: 160,
} as const;

export function isAiSystemDeploymentStatus(
  value: unknown,
): value is AiSystemDeploymentStatus {
  return (
    typeof value === 'string' &&
    (AI_SYSTEM_DEPLOYMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function isAiSystemRiskTier(value: unknown): value is AiSystemRiskTier {
  return (
    typeof value === 'string' &&
    (AI_SYSTEM_RISK_TIERS as readonly string[]).includes(value)
  );
}

export function isAiSystemDataClassification(
  value: unknown,
): value is AiSystemDataClassification {
  return (
    typeof value === 'string' &&
    (AI_SYSTEM_DATA_CLASSIFICATIONS as readonly string[]).includes(value)
  );
}

export function getAiSystemDeploymentStatusLabel(status: string): string {
  if (isAiSystemDeploymentStatus(status)) {
    return AI_SYSTEM_DEPLOYMENT_STATUS_LABELS[status];
  }
  return status;
}

export function getAiSystemRiskTierLabel(tier: string): string {
  if (isAiSystemRiskTier(tier)) {
    return AI_SYSTEM_RISK_TIER_LABELS[tier];
  }
  return tier;
}

export function getAiSystemRiskTierOrder(tier: string): number {
  if (isAiSystemRiskTier(tier)) {
    return AI_SYSTEM_RISK_TIER_ORDER[tier];
  }
  return 99;
}

export function getAiSystemDataClassificationLabel(classification: string): string {
  if (isAiSystemDataClassification(classification)) {
    return AI_SYSTEM_DATA_CLASSIFICATION_LABELS[classification];
  }
  return classification;
}

export type PolicyTitleLookup =
  | ReadonlyMap<string, string>
  | Readonly<Record<string, string>>
  | ReadonlyArray<{ id: string; title: string }>;

function buildPolicyTitleMap(lookup?: PolicyTitleLookup): Map<string, string> {
  const map = new Map<string, string>();
  if (!lookup) return map;
  if (lookup instanceof Map) {
    for (const [id, title] of lookup.entries()) {
      map.set(id, title);
    }
    return map;
  }
  if (Array.isArray(lookup)) {
    for (const item of lookup) {
      map.set(item.id, item.title);
    }
    return map;
  }
  for (const [id, title] of Object.entries(lookup)) {
    map.set(id, title);
  }
  return map;
}

export function computeSystemDriftImpacts(
  systems: ReadonlyArray<Pick<AiSystemRecord, 'id' | 'linkedObligationIds'>>,
  responses: ReadonlyArray<
    Pick<ObligationResponseRecord, 'obligationId' | 'policyId' | 'readinessStatus'>
  >,
  driftEvents: ReadonlyArray<Pick<DriftEventRecord, 'policyId' | 'acknowledgedAt'>>,
  policyTitleLookup?: PolicyTitleLookup,
): Record<string, AiSystemDriftImpact> {
  const responseByObligationId = new Map<
    string,
    Pick<ObligationResponseRecord, 'obligationId' | 'policyId' | 'readinessStatus'>
  >();
  for (const response of responses) {
    responseByObligationId.set(response.obligationId, response);
  }

  const openDriftCountByPolicyId = new Map<string, number>();
  for (const event of driftEvents) {
    if (event.acknowledgedAt !== null) continue;
    openDriftCountByPolicyId.set(
      event.policyId,
      (openDriftCountByPolicyId.get(event.policyId) ?? 0) + 1,
    );
  }

  const titleByPolicyId = buildPolicyTitleMap(policyTitleLookup);
  const impacts: Record<string, AiSystemDriftImpact> = {};

  for (const system of systems) {
    const impactedPolicyIds: string[] = [];
    const impactedPolicySet = new Set<string>();
    const impactedObligationIds: string[] = [];
    const impactedObligationSet = new Set<string>();

    for (const obligationId of system.linkedObligationIds) {
      const response = responseByObligationId.get(obligationId);
      const policyId =
        response?.policyId ??
        (obligationId.startsWith('instrument:')
          ? obligationId.slice('instrument:'.length)
          : null);
      if (!policyId) continue;

      const hasOpenPolicyDrift = (openDriftCountByPolicyId.get(policyId) ?? 0) > 0;
      const isResponseDrifted = response?.readinessStatus === 'drift_review_required';
      if (!hasOpenPolicyDrift && !isResponseDrifted) continue;

      if (!impactedObligationSet.has(obligationId)) {
        impactedObligationSet.add(obligationId);
        impactedObligationIds.push(obligationId);
      }
      if (!impactedPolicySet.has(policyId)) {
        impactedPolicySet.add(policyId);
        impactedPolicyIds.push(policyId);
      }
    }

    let openDriftCount = 0;
    for (const policyId of impactedPolicyIds) {
      openDriftCount += Math.max(1, openDriftCountByPolicyId.get(policyId) ?? 0);
    }

    const impactedPolicyTitles = impactedPolicyIds.map(
      (policyId) => titleByPolicyId.get(policyId) ?? policyId,
    );

    impacts[system.id] = {
      systemId: system.id,
      openDriftCount,
      impactedPolicyIds,
      impactedPolicyTitles,
      impactedObligationIds,
    };
  }

  return impacts;
}

export function summarizeAiSystems(
  systems: ReadonlyArray<
    Pick<AiSystemRecord, 'id' | 'deploymentStatus' | 'riskTier' | 'usesAdmApp17'>
  >,
  impacts:
    | Readonly<Record<string, AiSystemDriftImpact>>
    | ReadonlyArray<AiSystemDriftImpact>,
): AiSystemsSummary {
  const impactBySystemId = Array.isArray(impacts)
    ? new Map(impacts.map((item) => [item.systemId, item]))
    : new Map(Object.entries(impacts));

  const byRiskTier: Record<AiSystemRiskTier, number> = {
    low: 0,
    medium: 0,
    high: 0,
    critical: 0,
  };

  const byDeploymentStatus: Record<AiSystemDeploymentStatus, number> = {
    planned: 0,
    pilot: 0,
    production: 0,
    retired: 0,
  };

  let admApp17Count = 0;
  let driftImpactedCount = 0;
  let highOrCriticalCount = 0;

  for (const system of systems) {
    byRiskTier[system.riskTier] += 1;
    byDeploymentStatus[system.deploymentStatus] += 1;
    if (system.usesAdmApp17) admApp17Count += 1;
    if (system.riskTier === 'high' || system.riskTier === 'critical') {
      highOrCriticalCount += 1;
    }
    const impact = impactBySystemId.get(system.id);
    if (impact && impact.openDriftCount > 0) {
      driftImpactedCount += 1;
    }
  }

  return {
    total: systems.length,
    inProduction: byDeploymentStatus.production,
    pilot: byDeploymentStatus.pilot,
    planned: byDeploymentStatus.planned,
    retired: byDeploymentStatus.retired,
    admApp17Count,
    driftImpactedCount,
    highOrCriticalCount,
    byRiskTier,
    byDeploymentStatus,
  };
}
