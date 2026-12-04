import { getObligations, getPolicies } from "@/lib/data-service";
import type {
  InstrumentObligation,
  ObligationDomain,
  ObligationModality,
} from "@/lib/obligations";
import { sourceUrlsEqual } from "@/lib/source-url";
import type { Jurisdiction, Policy, PolicyStatus } from "@/types";

export const PUBLIC_OBLIGATION_STATUSES = [
  "verified",
  "pending_review",
] as const;

export type PublicObligationStatus =
  (typeof PUBLIC_OBLIGATION_STATUSES)[number];

export interface PublicObligationFilters {
  domain?: ObligationDomain;
  jurisdiction?: Jurisdiction;
  policyId?: string;
  modality?: ObligationModality;
  status?: PublicObligationStatus;
  q?: string;
}

export interface ApiPublicObligation {
  id: string;
  policyId: string;
  domain: ObligationDomain;
  actor: string;
  modality: ObligationModality;
  action: string;
  conditions: string[];
  exceptions: string[];
  topics: string[];
  status: PublicObligationStatus;
  sourceUrl: string;
  policaiUrl: string;
  source: {
    url: string;
    contentHash: string;
    locator: string;
    quote: string;
  };
  reviewedAt?: string;
  policy: {
    id: string;
    title: string;
    jurisdiction: Jurisdiction;
    agencies: string[];
    status: PolicyStatus;
    lastReviewedAt?: string;
    sourceUrl: string;
    policaiUrl: string;
  };
}

function policaiPolicyUrl(policyId: string): string {
  return `https://policai.org/policies/${encodeURIComponent(policyId)}`;
}

function projectPublicObligations(
  obligations: readonly InstrumentObligation[],
  policies: readonly Policy[],
  filters: PublicObligationFilters = {},
): ApiPublicObligation[] {
  const policiesById = new Map(policies.map((policy) => [policy.id, policy]));
  const query = filters.q?.trim().toLowerCase();

  return obligations
    .flatMap((obligation): ApiPublicObligation[] => {
      if (obligation.domain === "court") return [];
      if (obligation.verification.status === "rejected") return [];

      const policy = policiesById.get(obligation.policyId);
      if (!policy) return [];

      const policyHash = policy.verification?.source?.contentHash;
      if (!policyHash || policyHash !== obligation.source.contentHash) {
        return [];
      }

      const policyUrls = [
        policy.sourceUrl,
        policy.verification?.source?.url,
        policy.verification?.source?.finalUrl,
      ].filter((value): value is string => Boolean(value));

      if (
        !policyUrls.some((url) => sourceUrlsEqual(url, obligation.source.url))
      ) {
        return [];
      }

      const status: PublicObligationStatus =
        obligation.verification.status === "verified"
          ? "verified"
          : "pending_review";
      const policaiUrl = policaiPolicyUrl(policy.id);

      return [
        {
          id: obligation.id,
          policyId: obligation.policyId,
          domain: obligation.domain,
          actor: obligation.actor,
          modality: obligation.modality,
          action: obligation.action,
          conditions: [...obligation.conditions],
          exceptions: [...obligation.exceptions],
          topics: [...obligation.topics],
          status,
          sourceUrl: obligation.source.url,
          policaiUrl,
          source: {
            url: obligation.source.url,
            contentHash: obligation.source.contentHash,
            locator: obligation.source.locator,
            quote: obligation.source.quote,
          },
          ...(status === "verified" && obligation.verification.reviewedAt
            ? { reviewedAt: obligation.verification.reviewedAt }
            : {}),
          policy: {
            id: policy.id,
            title: policy.title,
            jurisdiction: policy.jurisdiction,
            agencies: [...policy.agencies],
            status: policy.status,
            ...(policy.lastReviewedAt
              ? { lastReviewedAt: policy.lastReviewedAt }
              : {}),
            sourceUrl: policy.sourceUrl,
            policaiUrl,
          },
        },
      ];
    })
    .filter((item) => {
      if (filters.domain && item.domain !== filters.domain) return false;
      if (
        filters.jurisdiction &&
        item.policy.jurisdiction !== filters.jurisdiction
      ) {
        return false;
      }
      if (filters.policyId && item.policyId !== filters.policyId) return false;
      if (filters.modality && item.modality !== filters.modality) return false;
      if (filters.status && item.status !== filters.status) return false;
      if (!query) return true;

      return [
        item.id,
        item.policyId,
        item.domain,
        item.actor,
        item.action,
        item.source.quote,
        item.source.locator,
        item.policy.title,
        ...item.policy.agencies,
        ...item.conditions,
        ...item.exceptions,
        ...item.topics,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    })
    .sort(
      (left, right) =>
        left.policy.title.localeCompare(right.policy.title) ||
        left.source.locator.localeCompare(right.source.locator, undefined, {
          numeric: true,
        }) ||
        left.id.localeCompare(right.id),
    );
}

export async function getPublicObligations(
  filters: PublicObligationFilters = {},
): Promise<ApiPublicObligation[]> {
  const [obligations, policies] = await Promise.all([
    getObligations(),
    getPolicies(),
  ]);
  return projectPublicObligations(obligations, policies, filters);
}
