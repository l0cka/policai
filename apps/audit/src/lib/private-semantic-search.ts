import { getCloudflareContext } from '@opennextjs/cloudflare';
import type { ClauseSearchHit } from './review-types';

export const SEMANTIC_EMBEDDING_MODEL = '@cf/baai/bge-m3';
export const CORPUS_R2_KEY_PREFIX = 'chunks/v1/';
export const DEFAULT_SEMANTIC_TIMEOUT_MS = 4000;
export const DEFAULT_SEMANTIC_TOP_K = 24;
export const DEFAULT_SEMANTIC_MAX_RESULTS = 24;

export type SemanticClauseCandidate = ClauseSearchHit;

export interface R2ObjectBody {
  text(): Promise<string>;
}

export interface R2BucketBinding {
  get(key: string): Promise<R2ObjectBody | null>;
}

export interface VectorizeMatch {
  id: string;
  score: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface VectorizeIndexBinding {
  query(
    vector: number[],
    options: {
      topK: number;
      filter?: Record<string, string>;
      returnMetadata?: 'all' | 'indexed' | 'none';
    },
  ): Promise<{ matches: VectorizeMatch[] }>;
}

export interface WorkersAiBinding {
  run(
    model: string,
    inputs: { text: string[] },
  ): Promise<{ data?: number[][] }>;
}

export interface PrivateSemanticEnv {
  AI?: WorkersAiBinding;
  VECTORIZE_CHUNKS?: VectorizeIndexBinding;
  CORPUS_R2?: R2BucketBinding;
}

export interface QueryPrivateSemanticClausesInput {
  queries: readonly string[];
  allowedPolicyIds: readonly string[];
  env?: PrivateSemanticEnv | null;
  timeoutMs?: number;
  topKPerQuery?: number;
  maxResults?: number;
  minScore?: number;
}

interface StoredPolicyChunk {
  id: string;
  policyId: string;
  sourceUrl?: string;
  sourceContentHash?: string;
  chunkHash?: string;
  reproductionTier?: string;
  headingPath?: string[];
  locator?: string;
  anchorSlug?: string;
  clauseKind?: string;
  excerpt?: string;
  text?: string;
}

interface StoredPolicyChunkBundle {
  policyId: string;
  policyTitle?: string;
  jurisdiction?: string;
  policyType?: string;
  legalForce?: string | null;
  sourceUrl?: string;
  sourceContentHash?: string;
  chunks?: StoredPolicyChunk[];
}

export async function resolveCloudflareSemanticEnv(): Promise<PrivateSemanticEnv | null> {
  try {
    const context = await getCloudflareContext({ async: true });
    const record = context?.env as Record<string, unknown> | undefined;
    if (!record || typeof record !== 'object') return null;

    const ai = record.AI as WorkersAiBinding | undefined;
    const vectorize = record.VECTORIZE_CHUNKS as VectorizeIndexBinding | undefined;
    const r2 = record.CORPUS_R2 as R2BucketBinding | undefined;

    if (
      typeof ai?.run !== 'function' ||
      typeof vectorize?.query !== 'function' ||
      typeof r2?.get !== 'function'
    ) {
      return null;
    }

    return {
      AI: ai,
      VECTORIZE_CHUNKS: vectorize,
      CORPUS_R2: r2,
    };
  } catch {
    return null;
  }
}

function normalizeQueries(queries: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of queries) {
    const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 512);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cleaned);
    if (unique.length >= 6) break;
  }
  return unique;
}

function hasCompleteSemanticEnv(
  env: PrivateSemanticEnv | null | undefined,
): env is Required<PrivateSemanticEnv> {
  return (
    Boolean(env) &&
    typeof env?.AI?.run === 'function' &&
    typeof env?.VECTORIZE_CHUNKS?.query === 'function' &&
    typeof env?.CORPUS_R2?.get === 'function'
  );
}

function parseBundlePayload(rawText: string): StoredPolicyChunkBundle | null {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const bundle = parsed as StoredPolicyChunkBundle;
    if (typeof bundle.policyId !== 'string' || !Array.isArray(bundle.chunks)) {
      return null;
    }
    return bundle;
  } catch {
    return null;
  }
}

function hydrateCandidate(
  bundle: StoredPolicyChunkBundle,
  chunk: StoredPolicyChunk,
  score: number,
): SemanticClauseCandidate | null {
  const chunkId = typeof chunk.id === 'string' ? chunk.id.trim() : '';
  const policyId = (
    typeof chunk.policyId === 'string' && chunk.policyId.trim()
      ? chunk.policyId
      : bundle.policyId
  ).trim();
  const locator = typeof chunk.locator === 'string' ? chunk.locator.trim() : '';
  const excerpt = typeof chunk.excerpt === 'string' ? chunk.excerpt.trim() : '';
  const fullText =
    chunk.reproductionTier === 'verbatim_full' &&
    typeof chunk.text === 'string' &&
    chunk.text.trim().length > 0
      ? chunk.text.trim()
      : undefined;

  if (!chunkId || !policyId || !locator || (!excerpt && !fullText)) {
    return null;
  }

  const policyTitle =
    typeof bundle.policyTitle === 'string' && bundle.policyTitle.trim()
      ? bundle.policyTitle.trim()
      : policyId;
  const headingPath = Array.isArray(chunk.headingPath)
    ? chunk.headingPath.filter((entry): entry is string => typeof entry === 'string')
    : undefined;
  const sourceUrl =
    (typeof chunk.sourceUrl === 'string' && chunk.sourceUrl) ||
    (typeof bundle.sourceUrl === 'string' ? bundle.sourceUrl : '');
  const sourceContentHash =
    (typeof chunk.sourceContentHash === 'string' && chunk.sourceContentHash) ||
    (typeof bundle.sourceContentHash === 'string' ? bundle.sourceContentHash : '');

  return {
    chunkId,
    policyId,
    policyTitle,
    jurisdiction: typeof bundle.jurisdiction === 'string' ? bundle.jurisdiction : undefined,
    policyType: typeof bundle.policyType === 'string' ? bundle.policyType : undefined,
    legalForce:
      typeof bundle.legalForce === 'string' || bundle.legalForce === null
        ? bundle.legalForce
        : undefined,
    locator,
    anchorSlug: typeof chunk.anchorSlug === 'string' ? chunk.anchorSlug : undefined,
    headingPath,
    clauseKind: typeof chunk.clauseKind === 'string' ? chunk.clauseKind : undefined,
    excerpt: excerpt || fullText || '',
    ...(fullText ? { text: fullText } : {}),
    sourceUrl,
    sourceContentHash,
    chunkHash: typeof chunk.chunkHash === 'string' ? chunk.chunkHash : undefined,
    score: Math.round(score * 10_000) / 10_000,
  };
}

async function runPrivateSemanticSearch(
  queries: readonly string[],
  allowedSet: ReadonlySet<string>,
  env: Required<PrivateSemanticEnv>,
  options: {
    topKPerQuery: number;
    maxResults: number;
    minScore: number;
  },
): Promise<SemanticClauseCandidate[]> {
  const aiResult = await env.AI.run(SEMANTIC_EMBEDDING_MODEL, {
    text: [...queries],
  });
  const vectors = aiResult?.data;
  if (!Array.isArray(vectors) || vectors.length === 0) {
    return [];
  }

  const singleFilter =
    allowedSet.size === 1 ? { policyId: Array.from(allowedSet)[0] } : undefined;

  const queryPromises = vectors
    .filter((vector): vector is number[] => Array.isArray(vector) && vector.length > 0)
    .map((vector) =>
      env.VECTORIZE_CHUNKS.query(vector, {
        topK: options.topKPerQuery,
        ...(singleFilter ? { filter: singleFilter } : {}),
        returnMetadata: 'all',
      }),
    );

  if (queryPromises.length === 0) {
    return [];
  }

  const queryOutcomes = await Promise.allSettled(queryPromises);
  const bestMatchByChunkId = new Map<
    string,
    { chunkId: string; policyId: string; score: number }
  >();

  for (const outcome of queryOutcomes) {
    if (outcome.status !== 'fulfilled') continue;
    const matches = outcome.value?.matches;
    if (!Array.isArray(matches)) continue;

    for (const match of matches) {
      const score =
        typeof match.score === 'number' && Number.isFinite(match.score)
          ? match.score
          : 0;
      if (score < options.minScore) continue;

      const chunkId =
        typeof match.metadata?.chunkId === 'string' && match.metadata.chunkId.trim()
          ? match.metadata.chunkId.trim()
          : typeof match.id === 'string'
            ? match.id.trim()
            : '';
      if (!chunkId) continue;

      const policyId =
        typeof match.metadata?.policyId === 'string' && match.metadata.policyId.trim()
          ? match.metadata.policyId.trim()
          : chunkId.split('::')[0].trim();
      if (!policyId || !allowedSet.has(policyId)) continue;

      const existing = bestMatchByChunkId.get(chunkId);
      if (!existing || score > existing.score) {
        bestMatchByChunkId.set(chunkId, { chunkId, policyId, score });
      }
    }
  }

  if (bestMatchByChunkId.size === 0) {
    return [];
  }

  const rankedMatches = Array.from(bestMatchByChunkId.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.chunkId.localeCompare(b.chunkId, 'en');
    })
    .slice(0, Math.max(options.maxResults * 2, options.maxResults));

  const candidatePolicyIds = Array.from(
    new Set(rankedMatches.map((entry) => entry.policyId)),
  );

  const bundleOutcomes = await Promise.allSettled(
    candidatePolicyIds.map(async (policyId) => {
      const object = await env.CORPUS_R2.get(`${CORPUS_R2_KEY_PREFIX}${policyId}.json`);
      if (!object) return null;
      const rawText = await object.text();
      return parseBundlePayload(rawText);
    }),
  );

  const chunksById = new Map<
    string,
    { bundle: StoredPolicyChunkBundle; chunk: StoredPolicyChunk }
  >();
  for (const outcome of bundleOutcomes) {
    if (outcome.status !== 'fulfilled' || !outcome.value) continue;
    const bundle = outcome.value;
    if (!allowedSet.has(bundle.policyId)) continue;
    for (const chunk of bundle.chunks ?? []) {
      if (typeof chunk.id === 'string' && chunk.id) {
        chunksById.set(chunk.id, { bundle, chunk });
      }
    }
  }

  const hydrated: SemanticClauseCandidate[] = [];
  for (const match of rankedMatches) {
    const resolved = chunksById.get(match.chunkId);
    if (!resolved) continue;
    const candidate = hydrateCandidate(resolved.bundle, resolved.chunk, match.score);
    if (!candidate || !allowedSet.has(candidate.policyId)) continue;
    hydrated.push(candidate);
    if (hydrated.length >= options.maxResults) break;
  }

  return hydrated;
}

export async function queryPrivateSemanticClauses(
  input: QueryPrivateSemanticClausesInput,
): Promise<SemanticClauseCandidate[]> {
  const queries = normalizeQueries(input.queries);
  if (queries.length === 0) return [];

  const allowedSet = new Set(
    input.allowedPolicyIds.map((id) => id.trim()).filter((id) => id.length > 0),
  );
  if (allowedSet.size === 0) return [];

  const env =
    input.env === undefined ? await resolveCloudflareSemanticEnv() : input.env;
  if (!hasCompleteSemanticEnv(env)) {
    return [];
  }

  const timeoutMs =
    typeof input.timeoutMs === 'number' &&
    Number.isFinite(input.timeoutMs) &&
    input.timeoutMs > 0
      ? input.timeoutMs
      : DEFAULT_SEMANTIC_TIMEOUT_MS;
  const topKPerQuery = Math.min(
    50,
    Math.max(1, Math.floor(input.topKPerQuery ?? DEFAULT_SEMANTIC_TOP_K)),
  );
  const maxResults = Math.min(
    100,
    Math.max(1, Math.floor(input.maxResults ?? DEFAULT_SEMANTIC_MAX_RESULTS)),
  );
  const minScore =
    typeof input.minScore === 'number' && Number.isFinite(input.minScore)
      ? input.minScore
      : 0;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const workPromise = runPrivateSemanticSearch(queries, allowedSet, env, {
    topKPerQuery,
    maxResults,
    minScore,
  }).catch(() => [] as SemanticClauseCandidate[]);

  const timeoutPromise = new Promise<SemanticClauseCandidate[]>((resolve) => {
    timer = setTimeout(() => resolve([]), timeoutMs);
  });

  try {
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
