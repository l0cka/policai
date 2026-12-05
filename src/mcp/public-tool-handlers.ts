import type { ClauseSearchHit } from "@/lib/chunks/search";
import type { ClauseKind, PolicyChunkBundle } from "@/lib/chunks/types";
import type { ObligationDomain, ObligationModality } from "@/lib/obligations";
import type {
  Audience,
  FoundRule,
  LegalForce,
} from "@/lib/rule-finder/scope";
import type {
  Agency,
  ApiCourtRequirement,
  ArticleType,
  CourtRequirementModality,
  Development,
  Jurisdiction,
  Policy,
  PolicyType,
  TimelineEvent,
} from "@/types";
import type {
  ApiPublicObligation,
  PublicObligationStatus,
} from "./public-obligations";
import {
  PUBLIC_REGISTER_NOTICE,
  policaiAnalysisUrl,
  policaiPolicyUrl,
} from "./public-tools";

interface ApiListResponse<T> {
  data: T[];
  total: number;
  success: boolean;
  error?: string;
}

interface ApiItemResponse<T> {
  data: T;
  success: boolean;
  error?: string;
}

interface ClauseSearchApiResponse {
  mode: "hybrid" | "lexical";
  total: number;
  data: ClauseSearchHit[];
  success: boolean;
  error?: string;
}

interface RuleFinderApiGroup {
  force: LegalForce;
  rules: FoundRule[];
}

interface AnalysisApiItem {
  slug: string;
  type: ArticleType;
  title: string;
  summary: string;
  publishedAt: string;
  updatedAt?: string;
  cites: string[];
  sources: string[];
  sourceUnderReview: boolean;
}

interface PublicStatusResponse {
  lastCollectedAt: string | null;
  lastHealthyAt: string | null;
  lastUsableAt: string | null;
  lastReviewedAt: string | null;
  collection: {
    health: string;
    dueSourceCount: number;
    successfulSourceCount: number;
    failedSourceCount: number;
    successRate: number;
    automaticSourceCount: number;
    manualSourceCount: number;
    manualCurrentCount: number;
    manualUnavailableCount: number;
  };
  latestDevelopment: {
    id: string;
    title: string;
    url: string;
    detectedAt: string;
    verificationStatus: string;
  } | null;
  success: boolean;
}

export interface PublicClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
}

function apiBaseUrl(baseUrl?: string) {
  let url: URL;
  try {
    url = new URL(
      baseUrl ?? process.env.POLICAI_API_BASE_URL ?? "https://policai.org",
    );
  } catch {
    throw new Error("POLICAI_API_BASE_URL must be a valid absolute URL.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("POLICAI_API_BASE_URL must use HTTP or HTTPS.");
  }
  return url;
}

async function requestApi<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined>,
  options: PublicClientOptions,
): Promise<T> {
  const url = new URL(path, apiBaseUrl(options.baseUrl));
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "")
      url.searchParams.set(key, String(value));
  }

  const response = await (options.fetch ?? fetch)(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  let body: T & { error?: string; success?: boolean };
  try {
    body = (await response.json()) as T & { error?: string; success?: boolean };
  } catch {
    throw new Error(
      `Policai API returned invalid JSON (HTTP ${response.status}).`,
    );
  }
  if (!response.ok || body.success === false) {
    throw new Error(
      body.error || `Policai API returned HTTP ${response.status}.`,
    );
  }
  return body;
}

export async function handleSearchPolicies(
  input: {
    query?: string;
    jurisdiction?: string;
    type?: string;
    status?: string;
    limit?: number;
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiListResponse<Policy>>(
    "/api/policies",
    {
      search: input.query,
      jurisdiction: input.jurisdiction,
      type: input.type,
      status: input.status,
    },
    options,
  );
  const limit = input.limit ?? 20;
  return {
    total: response.total,
    count: Math.min(response.data.length, limit),
    policies: response.data.slice(0, limit).map((policy) => ({
      id: policy.id,
      title: policy.title,
      description: policy.description,
      jurisdiction: policy.jurisdiction,
      type: policy.type,
      status: policy.status,
      effectiveDate: policy.effectiveDate,
      agencies: policy.agencies,
      sourceUrl: policy.sourceUrl,
      policaiUrl: policaiPolicyUrl(policy.id),
      aiSummary: policy.aiSummary,
      tags: policy.tags,
      themes: policy.themes,
      updatedAt: policy.updatedAt,
      lastReviewedAt: policy.lastReviewedAt,
      verificationStatus: policy.verification.status,
    })),
  };
}

export async function handleGetPolicy(
  input: { id: string },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiItemResponse<Policy>>(
    `/api/policies/${encodeURIComponent(input.id)}`,
    {},
    options,
  );
  return {
    ...response.data,
    policaiUrl: policaiPolicyUrl(response.data.id),
  };
}

export async function handleSearchCourtRequirements(
  input: {
    query?: string;
    jurisdiction?: string;
    policyId?: string;
    actor?: string;
    modality?: CourtRequirementModality;
    topic?: string;
    limit?: number;
    offset?: number;
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiListResponse<ApiCourtRequirement>>(
    "/api/court-requirements",
    {
      search: input.query,
      jurisdiction: input.jurisdiction,
      policyId: input.policyId,
      actor: input.actor,
      modality: input.modality,
      topic: input.topic,
      limit: input.limit ?? 50,
      offset: input.offset,
    },
    options,
  );
  return {
    total: response.total,
    offset: input.offset ?? 0,
    count: response.data.length,
    requirements: response.data,
  };
}

export async function handleSearchDevelopments(
  input: {
    query?: string;
    jurisdiction?: string;
    status?: string;
    since?: string;
    limit?: number;
    offset?: number;
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiListResponse<Development>>(
    "/api/developments",
    {
      search: input.query,
      jurisdiction: input.jurisdiction,
      status: input.status,
      since: input.since,
      limit: input.limit ?? 20,
      offset: input.offset,
    },
    options,
  );
  return {
    total: response.total,
    offset: input.offset ?? 0,
    developments: response.data.map((development) => ({
      id: development.id,
      title: development.title,
      summary: development.summary,
      jurisdiction: development.jurisdiction,
      publishedAt: development.publishedAt,
      detectedAt: development.detectedAt,
      relevanceScore: development.relevanceScore,
      classification: development.classification,
      status: development.status,
      url: development.url,
      verificationStatus: development.verification.status,
      relatedPolicyId: development.relatedPolicyId,
      ...(development.relatedPolicyId
        ? { policaiUrl: policaiPolicyUrl(development.relatedPolicyId) }
        : {}),
      relatedTimelineEventId: development.relatedTimelineEventId,
    })),
  };
}

export async function handleListTimeline(
  input: { jurisdiction?: string; limit?: number },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiListResponse<TimelineEvent>>(
    "/api/timeline",
    {
      jurisdiction: input.jurisdiction,
    },
    options,
  );
  const limit = input.limit ?? 20;
  const newestFirst = [...response.data].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
  return {
    total: response.total,
    count: Math.min(newestFirst.length, limit),
    events: newestFirst.slice(0, limit).map((event) => ({
      id: event.id,
      date: event.date,
      datePrecision: event.datePrecision,
      title: event.title,
      description: event.description,
      type: event.type,
      jurisdiction: event.jurisdiction,
      relatedPolicyId: event.relatedPolicyId,
      ...(event.relatedPolicyId
        ? { policaiUrl: policaiPolicyUrl(event.relatedPolicyId) }
        : {}),
      sourceUrl: event.sourceUrl,
      verificationStatus: event.verification.status,
    })),
  };
}

export async function handleListAgencies(
  input: {
    level?: string;
    jurisdiction?: string;
    commonwealth?: boolean;
    limit?: number;
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiListResponse<Agency>>(
    "/api/agencies",
    {
      level: input.level,
      jurisdiction: input.jurisdiction,
      commonwealth: input.commonwealth,
    },
    options,
  );
  const limit = input.limit ?? 50;
  return {
    total: response.total,
    count: Math.min(response.data.length, limit),
    agencies: response.data.slice(0, limit).map((agency) => ({
      id: agency.id,
      name: agency.name,
      acronym: agency.acronym,
      level: agency.level,
      jurisdiction: agency.jurisdiction,
      website: agency.website,
      hasPublishedStatement: agency.hasPublishedStatement,
      transparencyStatementUrl: agency.transparencyStatementUrl,
      lastUpdated: agency.lastUpdated,
      verificationStatus: agency.verification.status,
    })),
  };
}

export function handleGetStatus(options: PublicClientOptions = {}) {
  return requestApi<PublicStatusResponse>("/api/status", {}, options);
}

export async function handleListObligations(
  input: {
    domain?: ObligationDomain;
    jurisdiction?: Jurisdiction;
    policyId?: string;
    modality?: ObligationModality;
    status?: PublicObligationStatus;
    q?: string;
    limit?: number;
    offset?: number;
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiListResponse<ApiPublicObligation>>(
    "/api/obligations",
    {
      domain: input.domain,
      jurisdiction: input.jurisdiction,
      policyId: input.policyId,
      modality: input.modality,
      status: input.status,
      q: input.q,
      limit: input.limit ?? 50,
      offset: input.offset,
    },
    options,
  );
  return {
    notice: PUBLIC_REGISTER_NOTICE,
    total: response.total,
    offset: input.offset ?? 0,
    count: response.data.length,
    obligations: response.data,
  };
}

export async function handleFindRules(
  input: {
    audiences?: Audience[];
    jurisdictions?: Jurisdiction[];
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiListResponse<RuleFinderApiGroup>>(
    "/api/rule-finder",
    {
      who: input.audiences?.length ? input.audiences.join(",") : undefined,
      j: input.jurisdictions?.length
        ? input.jurisdictions.join(",")
        : undefined,
    },
    options,
  );
  return {
    notice: PUBLIC_REGISTER_NOTICE,
    total: response.total,
    groups: response.data.map((group) => ({
      force: group.force,
      rules: group.rules.map(({ policy, rule }) => ({
        policyId: policy.id,
        title: policy.title,
        jurisdiction: policy.jurisdiction,
        status: policy.status,
        legalForce: rule.legalForce,
        appliesTo: rule.appliesTo,
        sourceUrl: rule.scope.url,
        policaiUrl: policaiPolicyUrl(policy.id),
        scope: {
          quote: rule.scope.quote,
          pinpoint: rule.scope.pinpoint,
          url: rule.scope.url,
        },
      })),
    })),
  };
}

export async function handleSearchClauses(
  input: {
    q: string;
    jurisdiction?: Jurisdiction;
    type?: PolicyType;
    legalForce?: LegalForce;
    clauseKind?: ClauseKind;
    policyId?: string;
    policyIds?: string[];
    limit?: number;
    offset?: number;
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ClauseSearchApiResponse>(
    "/api/search/clauses",
    {
      q: input.q,
      jurisdiction: input.jurisdiction,
      type: input.type,
      legalForce: input.legalForce,
      clauseKind: input.clauseKind,
      policyId: input.policyId,
      policyIds: input.policyIds?.length
        ? input.policyIds.join(",")
        : undefined,
      limit: input.limit ?? 12,
      offset: input.offset,
    },
    options,
  );
  const results = response.data.map((hit) => ({
    ...hit,
    policaiUrl: policaiPolicyUrl(hit.policyId),
  }));
  return {
    notice: PUBLIC_REGISTER_NOTICE,
    mode: response.mode,
    total: response.total,
    offset: input.offset ?? 0,
    count: results.length,
    results,
  };
}

export async function handleGetPolicyChunks(
  input: {
    policyId: string;
    clauseKind?: ClauseKind;
    limit?: number;
    offset?: number;
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiItemResponse<PolicyChunkBundle>>(
    `/api/policies/${encodeURIComponent(input.policyId)}/chunks`,
    { format: "json" },
    options,
  );
  const bundle = response.data;
  const filtered = input.clauseKind
    ? bundle.chunks.filter((chunk) => chunk.clauseKind === input.clauseKind)
    : bundle.chunks;
  const offset = input.offset ?? 0;
  const limit = input.limit ?? 50;
  const chunks = filtered.slice(offset, offset + limit);
  return {
    notice: PUBLIC_REGISTER_NOTICE,
    policyId: bundle.policyId,
    policyTitle: bundle.policyTitle,
    jurisdiction: bundle.jurisdiction,
    policyType: bundle.policyType,
    legalForce: bundle.legalForce,
    sourceUrl: bundle.sourceUrl,
    policaiUrl: policaiPolicyUrl(bundle.policyId),
    sourceContentHash: bundle.sourceContentHash,
    reproductionTier: bundle.reproductionTier,
    ...(bundle.origin ? { origin: bundle.origin } : {}),
    licenceLabel: bundle.licenceLabel,
    ...(bundle.licenceUrl ? { licenceUrl: bundle.licenceUrl } : {}),
    generatedAt: bundle.generatedAt,
    totalChunks: filtered.length,
    offset,
    count: chunks.length,
    chunks,
  };
}

export async function handleListAnalysis(
  input: {
    type?: ArticleType;
    citing?: string;
    query?: string;
    limit?: number;
  },
  options: PublicClientOptions = {},
) {
  const response = await requestApi<ApiListResponse<AnalysisApiItem>>(
    "/api/analysis",
    {
      type: input.type,
      citing: input.citing,
      search: input.query,
    },
    options,
  );
  const limit = input.limit ?? 20;
  const sliced = response.data.slice(0, limit);
  return {
    notice: PUBLIC_REGISTER_NOTICE,
    total: response.total,
    count: sliced.length,
    articles: sliced.map((article) => {
      const policaiUrl = policaiAnalysisUrl(article.slug);
      return {
        slug: article.slug,
        type: article.type,
        title: article.title,
        summary: article.summary,
        publishedAt: article.publishedAt,
        ...(article.updatedAt ? { updatedAt: article.updatedAt } : {}),
        policaiUrl,
        sourceUrl: article.sources[0] ?? policaiUrl,
        sources: article.sources,
        cites: article.cites.map((policyId) => ({
          policyId,
          policaiUrl: policaiPolicyUrl(policyId),
        })),
        sourceUnderReview: article.sourceUnderReview,
      };
    }),
  };
}

export function toPublicToolText<T>(data: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}
