import { z } from "zod";
import { searchPolicyClauses } from "@/lib/chunks/search";
import {
  getChunkReuseOverrides,
  getPublicPolicyChunkBundle,
} from "@/lib/chunks/store";
import {
  getPublicCourtRequirements,
  toShownRequirement,
} from "@/lib/court-requirements";
import {
  summarizeRecordCompleteness,
  summarizeRecordFreshness,
} from "@/lib/coverage-report";
import {
  getAgencies,
  getArticles,
  getCollectionMeta,
  getCommonwealthAgencies,
  getDevelopments,
  getPolicies,
  getPolicyById,
  getRuleScopes,
  getSiteReuse,
  getSourceCheckTimes,
  getSourceMonitoring,
  getTimelineEvents,
} from "@/lib/data-service";
import { WATCH_SOURCES } from "@/lib/pipeline/sources";
import {
  findRules,
  reviewedRuleCount,
  type FinderPolicy,
} from "@/lib/rule-finder/scope";
import {
  assessSourceFreshness,
  summarizeSourceFreshness,
} from "@/lib/source-freshness";
import { summarizeManualSourceCoverage } from "@/lib/source-monitoring";
import { getPublicObligations } from "./public-obligations";
import {
  PUBLIC_REGISTER_NOTICE,
  PUBLIC_TOOL_SCHEMAS,
  policaiAnalysisUrl,
  policaiPolicyUrl,
  type PublicMcpToolName,
} from "./public-tools";

export type DirectToolResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

function formatValidationError(error: z.ZodError): string {
  return error.issues
    .map((issue) =>
      issue.path.length > 0
        ? `${issue.path.join(".")}: ${issue.message}`
        : issue.message,
    )
    .join("; ");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseToolArgs<T extends z.ZodRawShape>(
  shape: T,
  args: Record<string, unknown>,
):
  | { ok: true; data: z.infer<z.ZodObject<T>> }
  | { ok: false; error: string } {
  const parsed = z.object(shape).strict().safeParse(args);
  if (!parsed.success) {
    return { ok: false, error: formatValidationError(parsed.error) };
  }
  return { ok: true, data: parsed.data };
}

export function isPublicMcpToolName(value: string): value is PublicMcpToolName {
  return Object.prototype.hasOwnProperty.call(PUBLIC_TOOL_SCHEMAS, value);
}

export async function callPublicMcpTool(
  name: PublicMcpToolName,
  rawArgs: unknown,
): Promise<DirectToolResult> {
  const args = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
  if (!isPlainObject(args)) {
    return { ok: false, error: "Tool arguments must be an object." };
  }

  switch (name) {
    case "search_policies": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.search_policies, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const policies = await getPolicies({
        search: input.query,
        jurisdiction: input.jurisdiction,
        type: input.type,
        status: input.status,
      });
      const limit = input.limit ?? 20;
      const sliced = policies.slice(0, limit);
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          total: policies.length,
          count: sliced.length,
          policies: sliced.map((policy) => ({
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
        },
      };
    }

    case "get_policy": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.get_policy, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const policy = await getPolicyById(input.id);
      if (!policy) {
        return { ok: false, error: `Policy not found: ${input.id}` };
      }
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          policaiUrl: policaiPolicyUrl(policy.id),
          ...policy,
        },
      };
    }

    case "search_court_requirements": {
      const parsed = parseToolArgs(
        PUBLIC_TOOL_SCHEMAS.search_court_requirements,
        args,
      );
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const requirements = await getPublicCourtRequirements({
        search: input.query,
        jurisdiction: input.jurisdiction,
        policyId: input.policyId,
        actor: input.actor,
        modality: input.modality,
        topic: input.topic,
      });
      const limit = input.limit ?? 50;
      const offset = input.offset ?? 0;
      const sliced = requirements.slice(offset, offset + limit);
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          total: requirements.length,
          offset,
          count: sliced.length,
          requirements: sliced.map((requirement) => {
            const shown = toShownRequirement(requirement);
            return {
              ...shown,
              sourceUrl: requirement.source.url,
              policaiUrl: policaiPolicyUrl(requirement.policyId),
              source: { ...shown.source, url: requirement.source.url },
              policy: requirement.policy,
            };
          }),
        },
      };
    }

    case "search_developments": {
      const parsed = parseToolArgs(
        PUBLIC_TOOL_SCHEMAS.search_developments,
        args,
      );
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      if (input.since && Number.isNaN(Date.parse(input.since))) {
        return {
          ok: false,
          error: "Invalid since value. Use an ISO 8601 date or timestamp.",
        };
      }
      const developments = await getDevelopments({
        search: input.query,
        jurisdiction: input.jurisdiction,
        status: input.status,
        since: input.since,
      });
      const limit = input.limit ?? 20;
      const offset = input.offset ?? 0;
      const sliced = developments.slice(offset, offset + limit);
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          total: developments.length,
          offset,
          count: sliced.length,
          developments: sliced.map((development) => ({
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
            sourceUrl: development.url,
            verificationStatus: development.verification.status,
            relatedPolicyId: development.relatedPolicyId,
            ...(development.relatedPolicyId
              ? { policaiUrl: policaiPolicyUrl(development.relatedPolicyId) }
              : {}),
            relatedTimelineEventId: development.relatedTimelineEventId,
          })),
        },
      };
    }

    case "list_timeline": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.list_timeline, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const events = await getTimelineEvents(
        { jurisdiction: input.jurisdiction },
        { scope: "policy-register" },
      );
      const limit = input.limit ?? 20;
      const newestFirst = [...events].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );
      const sliced = newestFirst.slice(0, limit);
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          total: events.length,
          count: sliced.length,
          events: sliced.map((event) => ({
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
        },
      };
    }

    case "list_agencies": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.list_agencies, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const agencies =
        input.commonwealth === true
          ? await getCommonwealthAgencies()
          : await getAgencies({
              level: input.level,
              jurisdiction: input.jurisdiction,
            });
      const limit = input.limit ?? 50;
      const sliced = agencies.slice(0, limit);
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          total: agencies.length,
          count: sliced.length,
          agencies: sliced.map((agency) => ({
            id: agency.id,
            name: agency.name,
            acronym: agency.acronym,
            level: agency.level,
            jurisdiction: agency.jurisdiction,
            website: agency.website,
            sourceUrl: agency.transparencyStatementUrl ?? agency.website,
            hasPublishedStatement: agency.hasPublishedStatement,
            transparencyStatementUrl: agency.transparencyStatementUrl,
            lastUpdated: agency.lastUpdated,
            verificationStatus: agency.verification.status,
          })),
        },
      };
    }

    case "get_status": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.get_status, args);
      if (!parsed.ok) return parsed;
      const [meta, recentDevelopments, monitoring, checkTimes, policies] =
        await Promise.all([
          getCollectionMeta(),
          getDevelopments({ limit: 1, orderBy: "detected" }),
          getSourceMonitoring(),
          getSourceCheckTimes(),
          getPolicies(),
        ]);
      const manualCoverage = summarizeManualSourceCoverage(
        WATCH_SOURCES,
        monitoring,
      );
      const freshness = summarizeSourceFreshness(
        assessSourceFreshness(WATCH_SOURCES, checkTimes, new Date(), monitoring),
      );
      const recordFreshness = summarizeRecordFreshness(policies);
      const completeness = summarizeRecordCompleteness(policies);
      const latest = recentDevelopments[0];
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          lastCollectedAt: meta.lastCollectedAt,
          lastHealthyAt: meta.lastHealthyAt,
          lastUsableAt: meta.lastUsableAt,
          lastReviewedAt: meta.lastReviewedAt,
          collection: {
            health: meta.collector.health,
            dueSourceCount: meta.collector.dueSourceCount,
            successfulSourceCount: meta.collector.successfulSourceCount,
            failedSourceCount: meta.collector.failedSourceCount,
            successRate: meta.collector.successRate,
            automaticSourceCount: meta.collector.automaticSourceCount,
            manualSourceCount: meta.collector.manualSourceCount,
            manualCurrentCount: manualCoverage.current,
            manualUnavailableCount: manualCoverage.unavailable,
            overdueSourceCount: freshness.overdue,
            neverCheckedSourceCount: freshness.neverChecked,
          },
          records: {
            publicCount: policies.length,
            overdueReviewCount: recordFreshness.overdue,
            oldestReviewAgeDays: recordFreshness.oldestAgeDays,
            completeCount: completeness.complete,
            missingExpectedFields: Object.fromEntries(
              Object.entries(completeness.missing).map(([field, ids]) => [
                field,
                ids.length,
              ]),
            ),
          },
          latestDevelopment: latest
            ? {
                id: latest.id,
                title: latest.title,
                url: latest.url,
                detectedAt: latest.detectedAt,
                verificationStatus: latest.verification.status,
              }
            : null,
        },
      };
    }

    case "list_obligations": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.list_obligations, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const obligations = await getPublicObligations({
        domain: input.domain,
        jurisdiction: input.jurisdiction,
        policyId: input.policyId,
        modality: input.modality,
        status: input.status,
        q: input.q,
      });
      const limit = input.limit ?? 50;
      const offset = input.offset ?? 0;
      const sliced = obligations.slice(offset, offset + limit);
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          total: obligations.length,
          offset,
          count: sliced.length,
          obligations: sliced,
        },
      };
    }

    case "find_rules": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.find_rules, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const [scopes, policies] = await Promise.all([
        getRuleScopes(),
        getPolicies(),
      ]);
      if (reviewedRuleCount(scopes) === 0) {
        return {
          ok: true,
          data: {
            notice: PUBLIC_REGISTER_NOTICE,
            total: 0,
            groups: [],
          },
        };
      }
      const reviewed = scopes.filter(
        (scope) => scope.kind === "rule" && scope.review.status === "reviewed",
      );
      const rows: FinderPolicy[] = policies.map(
        ({ id, title, jurisdiction, status }) => ({
          id,
          title,
          jurisdiction,
          status,
        }),
      );
      const groups = findRules(reviewed, rows, {
        audiences: new Set(input.audiences ?? []),
        jurisdictions: new Set(input.jurisdictions ?? []),
      });
      const total = groups.reduce((sum, group) => sum + group.rules.length, 0);
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          total,
          groups: groups.map((group) => ({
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
        },
      };
    }

    case "search_clauses": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.search_clauses, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const outcome = await searchPolicyClauses({
        q: input.q,
        jurisdiction: input.jurisdiction,
        policyType: input.type,
        legalForce: input.legalForce,
        clauseKind: input.clauseKind,
        policyId: input.policyId,
        policyIds: input.policyIds,
        limit: input.limit ?? 12,
        offset: input.offset,
      });
      const results = outcome.results.map((hit) => ({
        ...hit,
        policaiUrl: policaiPolicyUrl(hit.policyId),
      }));
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          mode: outcome.mode,
          total: outcome.total,
          offset: input.offset ?? 0,
          count: results.length,
          results,
        },
      };
    }

    case "get_policy_chunks": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.get_policy_chunks, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const policy = await getPolicyById(input.policyId);
      if (!policy) {
        return { ok: false, error: `Policy not found: ${input.policyId}` };
      }
      const [courtRequirements, ruleScopes, siteReuse, overrides] =
        await Promise.all([
          policy.type === "practice_note"
            ? getPublicCourtRequirements({ policyId: policy.id })
            : Promise.resolve([]),
          getRuleScopes(),
          getSiteReuse(),
          getChunkReuseOverrides(),
        ]);
      const bundle = await getPublicPolicyChunkBundle({
        policy,
        courtRequirements,
        ruleScope: ruleScopes.find((scope) => scope.policyId === policy.id),
        siteReuse,
        overrides,
      });
      const filtered = input.clauseKind
        ? bundle.chunks.filter((chunk) => chunk.clauseKind === input.clauseKind)
        : bundle.chunks;
      const offset = input.offset ?? 0;
      const limit = input.limit ?? 50;
      const chunks = filtered.slice(offset, offset + limit);
      return {
        ok: true,
        data: {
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
        },
      };
    }

    case "list_analysis": {
      const parsed = parseToolArgs(PUBLIC_TOOL_SCHEMAS.list_analysis, args);
      if (!parsed.ok) return parsed;
      const input = parsed.data;
      const articles = await getArticles({
        type: input.type,
        citing: input.citing,
      });
      const query = input.query?.trim().toLowerCase();
      const filtered = query
        ? articles.filter(
            (article) =>
              article.title.toLowerCase().includes(query) ||
              article.summary.toLowerCase().includes(query) ||
              article.slug.toLowerCase().includes(query),
          )
        : articles;
      const limit = input.limit ?? 20;
      const sliced = filtered.slice(0, limit);
      return {
        ok: true,
        data: {
          notice: PUBLIC_REGISTER_NOTICE,
          total: filtered.length,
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
        },
      };
    }
  }
}
