import type { SubscriptionPlan } from './pricing';

export const API_KEY_PREFIX = 'pa_live_';
export const API_KEY_ROLES = ['viewer', 'contributor'] as const;
export type ApiKeyRole = (typeof API_KEY_ROLES)[number];

export const API_KEY_SCOPES = [
  'read:assessments',
  'read:clauses',
  'read:drift',
  'read:systems',
  'write:reviews',
  'write:gaps',
] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const VIEWER_ALLOWED_SCOPES: readonly ApiKeyScope[] = [
  'read:assessments',
  'read:clauses',
  'read:drift',
  'read:systems',
];

export const WRITE_API_KEY_SCOPES: ReadonlySet<ApiKeyScope> = new Set([
  'write:reviews',
  'write:gaps',
]);

export const API_USAGE_METRICS = ['mcp_call', 'doc_triage', 'clause_search'] as const;
export type ApiUsageMetric = (typeof API_USAGE_METRICS)[number];

export interface ApiPlanQuota {
  maxKeys: number | null;
  monthlyCalls: number;
  monthlyTriages: number;
  signedWebhooks: boolean;
}

export const API_PLAN_QUOTAS: Readonly<Record<SubscriptionPlan, ApiPlanQuota>> = {
  free: {
    maxKeys: 0,
    monthlyCalls: 0,
    monthlyTriages: 0,
    signedWebhooks: false,
  },
  practitioner: {
    maxKeys: 2,
    monthlyCalls: 1000,
    monthlyTriages: 25,
    signedWebhooks: false,
  },
  team: {
    maxKeys: 10,
    monthlyCalls: 10000,
    monthlyTriages: 150,
    signedWebhooks: true,
  },
  enterprise: {
    maxKeys: null,
    monthlyCalls: 50000,
    monthlyTriages: 1000,
    signedWebhooks: true,
  },
};

export const HUMAN_ATTESTATION_GUARDRAIL_MESSAGE =
  'Human-Attestation Guardrail: API keys are limited to viewer or contributor roles and cannot submit formal evidence_recorded or not_applicable_documented attestations or acknowledge regulatory drift.';

export const API_UPGRADE_URL = 'https://audit.policai.org/pricing';

export interface ApiKeyRecord {
  id: string;
  orgId: string;
  createdBy: string | null;
  createdByEmail: string | null;
  name: string;
  keyPrefix: string;
  role: ApiKeyRole;
  scopes: ApiKeyScope[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ApiKeyAuthContext {
  keyId: string;
  orgId: string;
  orgName: string;
  createdBy: string | null;
  role: ApiKeyRole;
  scopes: ApiKeyScope[];
  planTier: SubscriptionPlan;
  planStatus: string;
  keyPrefix: string;
  keyName: string;
}

export interface OrgApiUsageSummary {
  periodStart: string;
  periodEnd: string;
  plan: SubscriptionPlan;
  quota: ApiPlanQuota;
  activeKeys: number;
  monthlyCallsUsed: number;
  monthlyTriagesUsed: number;
  clauseSearchesUsed: number;
  migrationPending: boolean;
}

export function buildMcpClientConfigSnippet(apiKeyPlaceholder = 'pa_live_YOUR_API_KEY'): string {
  return JSON.stringify(
    {
      mcpServers: {
        'policai-audit': {
          url: 'https://audit.policai.org/mcp',
          headers: {
            Authorization: `Bearer ${apiKeyPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );
}
