import { citeRecord } from '@/lib/cite';
import { getPublicCourtRequirements } from '@/lib/court-requirements';
import {
  getPolicies,
  getRuleScopes,
  getSiteReuse,
} from '@/lib/data-service';
import type { RuleScope } from '@/lib/rule-finder/scope';
import type { SiteReuse } from '@/lib/watch-coverage/site-reuse';
import type { CourtRequirement, Policy } from '@/types';
import { EMBEDDING_MODEL_WORKERS_AI } from './embeddings';
import {
  getChunkReuseOverrides,
  getCorpusBindings,
  getPublicPolicyChunkBundle,
  type CorpusCloudflareBindings,
} from './store';
import type {
  ChunkReuseOverride,
  ClauseKind,
  PolicyChunk,
  PolicyChunkBundle,
  ReproductionTier,
} from './types';

export interface ClauseSearchQuery {
  q: string;
  jurisdiction?: string;
  policyType?: string;
  legalForce?: string;
  clauseKind?: ClauseKind;
  policyId?: string;
  policyIds?: readonly string[];
  limit?: number;
  offset?: number;
}

export interface ClauseSearchHit {
  chunkId: string;
  policyId: string;
  policyTitle: string;
  jurisdiction: string;
  policyType: string;
  legalForce: string | null;
  locator: string;
  anchorSlug: string;
  headingPath: string[];
  clauseKind: ClauseKind;
  reproductionTier: ReproductionTier;
  licenceLabel: string;
  excerpt: string;
  text?: string;
  citation: string;
  sourceUrl: string;
  sourceContentHash: string;
  chunkHash: string;
  score: number;
}

export interface ClauseSearchResponse {
  mode: 'hybrid' | 'lexical';
  total: number;
  results: ClauseSearchHit[];
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'are',
  'what',
  'how',
  'does',
  'about',
  'into',
  'when',
  'where',
  'which',
  'their',
  'they',
  'have',
  'must',
]);

function tokenizeQuery(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9.\-\s]/g, ' ')
    .split(/\s+/)
    .map((token) => token.replace(/^\.+|\.+$/g, ''))
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

export function scoreChunkLexically(
  query: string,
  tokens: readonly string[],
  bundle: PolicyChunkBundle,
  chunk: PolicyChunk,
  agencies: readonly string[] = [],
): number {
  const normalizedQuery = query.trim().toLowerCase();
  const titleText = `${bundle.policyTitle} ${agencies.join(' ')} ${bundle.policyId.replace(/-/g, ' ')}`.toLowerCase();
  const headingText = `${chunk.headingPath.join(' ')} ${chunk.locator}`.toLowerCase();
  const bodyText = (chunk.text ?? chunk.excerpt).toLowerCase();
  const combined = `${titleText} ${headingText} ${bodyText}`;

  let score = 0;
  if (normalizedQuery.length >= 3) {
    if (headingText.includes(normalizedQuery)) score += 10;
    else if (bodyText.includes(normalizedQuery)) score += 6;
    else if (titleText.includes(normalizedQuery)) score += 5;
  }

  let matchedTerms = 0;
  for (const token of tokens) {
    const inHeading = headingText.includes(token);
    const inTitle = titleText.includes(token);
    const inBody = bodyText.includes(token);
    if (inHeading || inTitle || inBody) {
      matchedTerms += 1;
      if (inHeading) score += 3;
      if (inTitle) score += 2;
      if (inBody) {
        const occurrences = Math.min(4, bodyText.split(token).length - 1);
        score += 1.5 + (occurrences - 1) * 0.4;
      }
    }
  }

  if (tokens.length > 0 && matchedTerms === 0 && score === 0) {
    return 0;
  }

  if (tokens.length > 1 && matchedTerms === tokens.length) {
    score += 3.5;
  }

  if (
    bundle.jurisdiction !== 'federal' &&
    combined.includes(bundle.jurisdiction) &&
    tokens.includes(bundle.jurisdiction)
  ) {
    score += 1.5;
  }

  return score;
}

function diversifyResults<T extends { policyId: string }>(
  items: readonly T[],
  limit: number,
  maxPerPolicy: number,
): T[] {
  const counts = new Map<string, number>();
  const selected: T[] = [];
  for (const item of items) {
    const used = counts.get(item.policyId) ?? 0;
    if (used >= maxPerPolicy) continue;
    counts.set(item.policyId, used + 1);
    selected.push(item);
    if (selected.length >= limit) break;
  }
  return selected;
}

export function fuseReciprocalRank(
  vectorRank: number | undefined,
  lexicalRank: number | undefined,
  k: number = 60,
): number {
  const vec = vectorRank !== undefined ? 1 / (k + vectorRank) : 0;
  const lex = lexicalRank !== undefined ? 1 / (k + lexicalRank) : 0;
  return vec + lex;
}

function toHit(
  bundle: PolicyChunkBundle,
  policy: Policy,
  chunk: PolicyChunk,
  score: number,
): ClauseSearchHit {
  const baseCitation = citeRecord(policy).citation;
  const citation = `${baseCitation}, ${chunk.locator}`;
  return {
    chunkId: chunk.id,
    policyId: bundle.policyId,
    policyTitle: bundle.policyTitle,
    jurisdiction: bundle.jurisdiction,
    policyType: bundle.policyType,
    legalForce: bundle.legalForce,
    locator: chunk.locator,
    anchorSlug: chunk.anchorSlug,
    headingPath: chunk.headingPath,
    clauseKind: chunk.clauseKind,
    reproductionTier: chunk.reproductionTier,
    licenceLabel: chunk.licenceLabel,
    excerpt: chunk.excerpt,
    ...(chunk.reproductionTier === 'verbatim_full' && chunk.text
      ? { text: chunk.text }
      : {}),
    citation,
    sourceUrl: chunk.sourceUrl,
    sourceContentHash: chunk.sourceContentHash,
    chunkHash: chunk.chunkHash,
    score: Math.round(score * 10_000) / 10_000,
  };
}

export async function searchPolicyClauses(
  input: ClauseSearchQuery,
  deps?: {
    policies?: readonly Policy[];
    courtRequirements?: readonly CourtRequirement[];
    ruleScopes?: readonly RuleScope[];
    siteReuse?: readonly SiteReuse[];
    overrides?: readonly ChunkReuseOverride[];
    bindings?: CorpusCloudflareBindings;
  },
): Promise<ClauseSearchResponse> {
  const trimmedQuery = input.q.trim();
  const limit = Math.min(30, Math.max(1, input.limit ?? 12));
  const offset = Math.max(0, input.offset ?? 0);
  if (!trimmedQuery) {
    return { mode: 'lexical', total: 0, results: [] };
  }

  const [policies, courtRequirements, ruleScopes, siteReuse, overrides, bindings] =
    await Promise.all([
      deps?.policies ? Promise.resolve(deps.policies) : getPolicies(),
      deps?.courtRequirements
        ? Promise.resolve(deps.courtRequirements)
        : getPublicCourtRequirements(),
      deps?.ruleScopes ? Promise.resolve(deps.ruleScopes) : getRuleScopes(),
      deps?.siteReuse ? Promise.resolve(deps.siteReuse) : getSiteReuse(),
      deps?.overrides
        ? Promise.resolve(deps.overrides)
        : getChunkReuseOverrides(),
      deps?.bindings ? Promise.resolve(deps.bindings) : getCorpusBindings(),
    ]);

  const scopeByPolicy = new Map(ruleScopes.map((scope) => [scope.policyId, scope]));
  const reqsByPolicy = new Map<string, CourtRequirement[]>();
  for (const req of courtRequirements) {
    const list = reqsByPolicy.get(req.policyId) ?? [];
    list.push(req);
    reqsByPolicy.set(req.policyId, list);
  }

  const policyIdSet =
    input.policyIds && input.policyIds.length > 0
      ? new Set(input.policyIds)
      : null;

  const eligiblePolicies = policies.filter((policy) => {
    if (input.policyId && policy.id !== input.policyId) return false;
    if (policyIdSet && !policyIdSet.has(policy.id)) return false;
    if (input.jurisdiction && policy.jurisdiction !== input.jurisdiction) {
      return false;
    }
    if (input.policyType && policy.type !== input.policyType) return false;
    if (input.legalForce) {
      const scope = scopeByPolicy.get(policy.id);
      const force = scope?.kind === 'rule' ? scope.legalForce : null;
      if (force !== input.legalForce) return false;
    }
    return true;
  });

  const eligibleById = new Map(eligiblePolicies.map((policy) => [policy.id, policy]));
  const queryTokens = tokenizeQuery(trimmedQuery);

  if (bindings.ai && bindings.vectorize && bindings.r2) {
    try {
      const aiResult = await bindings.ai.run(EMBEDDING_MODEL_WORKERS_AI, {
        text: [trimmedQuery],
      });
      const vector = aiResult.data?.[0];
      if (Array.isArray(vector) && vector.length > 0) {
        const filter: Record<string, string> = {};
        if (input.policyId) {
          filter.policyId = input.policyId;
        } else if (policyIdSet && policyIdSet.size === 1) {
          filter.policyId = [...policyIdSet][0];
        }
        if (input.jurisdiction) filter.jurisdiction = input.jurisdiction;
        if (input.policyType) filter.policyType = input.policyType;
        if (input.legalForce) filter.legalForce = input.legalForce;
        if (input.clauseKind) filter.clauseKind = input.clauseKind;

        const queried = await bindings.vectorize.query(vector, {
          topK: policyIdSet ? 50 : 40,
          ...(Object.keys(filter).length > 0 ? { filter } : {}),
          returnMetadata: 'all',
        });

        const vectorRankByChunk = new Map<string, number>();
        const candidatePolicyIds = new Set<string>();
        queried.matches.forEach((match, idx) => {
          const matchedChunkId =
            typeof match.metadata?.chunkId === 'string' && match.metadata.chunkId
              ? match.metadata.chunkId
              : match.id;
          const policyId =
            typeof match.metadata?.policyId === 'string'
              ? match.metadata.policyId
              : matchedChunkId.split('::')[0];
          if (!eligibleById.has(policyId)) return;
          vectorRankByChunk.set(matchedChunkId, idx + 1);
          candidatePolicyIds.add(policyId);
        });

        if (policyIdSet && eligiblePolicies.length <= 35) {
          for (const policy of eligiblePolicies) {
            candidatePolicyIds.add(policy.id);
          }
        }

        const bundles = await Promise.all(
          [...candidatePolicyIds].map((policyId) =>
            getPublicPolicyChunkBundle({
              policy: eligibleById.get(policyId)!,
              courtRequirements: reqsByPolicy.get(policyId) ?? [],
              ruleScope: scopeByPolicy.get(policyId),
              siteReuse,
              overrides,
              bindings,
            }),
          ),
        );

        const candidates: Array<{
          bundle: PolicyChunkBundle;
          policy: Policy;
          chunk: PolicyChunk;
          lexicalScore: number;
          vectorRank?: number;
        }> = [];
        for (const bundle of bundles) {
          const policy = eligibleById.get(bundle.policyId);
          if (!policy) continue;
          for (const chunk of bundle.chunks) {
            if (input.clauseKind && chunk.clauseKind !== input.clauseKind) continue;
            const vectorRank = vectorRankByChunk.get(chunk.id);
            const lexicalScore = scoreChunkLexically(
              trimmedQuery,
              queryTokens,
              bundle,
              chunk,
              policy.agencies,
            );
            if (vectorRank === undefined && lexicalScore <= 0) continue;
            candidates.push({ bundle, policy, chunk, lexicalScore, vectorRank });
          }
        }

        const lexicalSorted = [...candidates]
          .filter((c) => c.lexicalScore > 0)
          .sort((a, b) => b.lexicalScore - a.lexicalScore);
        const lexicalRankByChunk = new Map<string, number>();
        lexicalSorted.forEach((c, idx) =>
          lexicalRankByChunk.set(c.chunk.id, idx + 1),
        );

        const ranked = candidates
          .map((c) => ({
            ...c,
            fused: fuseReciprocalRank(
              c.vectorRank,
              lexicalRankByChunk.get(c.chunk.id),
            ),
          }))
          .sort((a, b) => b.fused - a.fused);

        const capped = input.policyId
          ? ranked.slice(offset, offset + limit)
          : diversifyResults(
              ranked.map((item) => ({ ...item, policyId: item.policy.id })),
              offset + limit,
              3,
            ).slice(offset);
        return {
          mode: 'hybrid',
          total: ranked.length,
          results: capped.map((item) => toHit(item.bundle, item.policy, item.chunk, item.fused)),
        };
      }
    } catch (error) {
      console.warn(
        'Hybrid clause search unavailable; falling back to lexical search:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  const bundles = await Promise.all(
    eligiblePolicies.map((policy) =>
      getPublicPolicyChunkBundle({
        policy,
        courtRequirements: reqsByPolicy.get(policy.id) ?? [],
        ruleScope: scopeByPolicy.get(policy.id),
        siteReuse,
        overrides,
        bindings,
      }),
    ),
  );

  const scored: Array<{
    bundle: PolicyChunkBundle;
    policy: Policy;
    chunk: PolicyChunk;
    score: number;
  }> = [];

  for (const bundle of bundles) {
    const policy = eligibleById.get(bundle.policyId);
    if (!policy) continue;
    for (const chunk of bundle.chunks) {
      if (input.clauseKind && chunk.clauseKind !== input.clauseKind) continue;
      const score = scoreChunkLexically(
        trimmedQuery,
        queryTokens,
        bundle,
        chunk,
        policy.agencies,
      );
      if (score <= 0) continue;
      scored.push({ bundle, policy, chunk, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const capped = input.policyId
    ? scored.slice(offset, offset + limit)
    : diversifyResults(
        scored.map((item) => ({ ...item, policyId: item.policy.id })),
        offset + limit,
        3,
      ).slice(offset);
  return {
    mode: 'lexical',
    total: scored.length,
    results: capped.map((item) => toHit(item.bundle, item.policy, item.chunk, item.score)),
  };
}
