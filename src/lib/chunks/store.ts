import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { dataFile } from '@/lib/data-files';
import { readJsonFile } from '@/lib/file-store';
import type { RuleScope } from '@/lib/rule-finder/scope';
import type { SiteReuse } from '@/lib/watch-coverage/site-reuse';
import type { CourtRequirement, Policy } from '@/types';
import {
  computeChunkHash,
  estimateTokens,
  inferClauseKind,
  slugifyAnchor,
} from './chunker';
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL_WORKERS_AI } from './embeddings';
import {
  boundPinpointExcerpt,
  resolveChunkReproductionTier,
  sanitizeBundleForPublic,
} from './licence';
import type {
  ChunkDiffsFile,
  ChunkReuseOverride,
  ChunksManifest,
  PolicyChunk,
  PolicyChunkBundle,
} from './types';

interface R2ObjectBody {
  text(): Promise<string>;
}

interface R2BucketBinding {
  get(key: string): Promise<R2ObjectBody | null>;
}

interface VectorizeMatch {
  id: string;
  score: number;
  metadata?: Record<string, string | number | boolean>;
}

interface VectorizeIndexBinding {
  query(
    vector: number[],
    options: {
      topK: number;
      filter?: Record<string, string>;
      returnMetadata?: 'all' | 'indexed' | 'none';
    },
  ): Promise<{ matches: VectorizeMatch[] }>;
}

interface WorkersAiBinding {
  run(
    model: string,
    inputs: { text: string[] },
  ): Promise<{ data?: number[][] }>;
}

export interface CorpusCloudflareBindings {
  r2?: R2BucketBinding;
  vectorize?: VectorizeIndexBinding;
  ai?: WorkersAiBinding;
}

export async function getCorpusBindings(): Promise<CorpusCloudflareBindings> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    const record = env as Record<string, unknown>;
    const r2 = record.CORPUS_R2 as R2BucketBinding | undefined;
    const vectorize = record.VECTORIZE_CHUNKS as VectorizeIndexBinding | undefined;
    const ai = record.AI as WorkersAiBinding | undefined;
    return {
      ...(typeof r2?.get === 'function' ? { r2 } : {}),
      ...(typeof vectorize?.query === 'function' ? { vectorize } : {}),
      ...(typeof ai?.run === 'function' ? { ai } : {}),
    };
  } catch {
    return {};
  }
}

export async function getChunksManifest(): Promise<ChunksManifest> {
  return readJsonFile<ChunksManifest>(dataFile('chunksManifest'), {
    schemaVersion: 1,
    generatedAt: '2026-12-03T00:00:00.000Z',
    embeddingModel: EMBEDDING_MODEL_WORKERS_AI,
    embeddingDimensions: EMBEDDING_DIMENSIONS,
    entries: [],
  });
}

export async function getChunkReuseOverrides(): Promise<ChunkReuseOverride[]> {
  return readJsonFile<ChunkReuseOverride[]>(dataFile('chunkReuseOverrides'), []);
}

export async function getChunkDiffs(): Promise<ChunkDiffsFile> {
  return readJsonFile<ChunkDiffsFile>(dataFile('chunkDiffs'), {
    schemaVersion: 1,
    generatedAt: '2026-12-03T00:00:00.000Z',
    diffs: {},
  });
}

function synthesizeBundleFromRegister(input: {
  policy: Policy;
  courtRequirements: readonly CourtRequirement[];
  ruleScope?: RuleScope;
  siteReuse: readonly SiteReuse[];
  overrides: readonly ChunkReuseOverride[];
}): PolicyChunkBundle {
  const { policy } = input;
  const sourceUrl = policy.verification?.source?.url || policy.sourceUrl;
  const sourceContentHash = policy.verification?.source?.contentHash ?? '';
  const reproduction = resolveChunkReproductionTier({
    policyId: policy.id,
    sourceUrl,
    siteReuse: input.siteReuse,
    overrides: input.overrides,
  });
  const legalForce =
    input.ruleScope?.kind === 'rule' ? input.ruleScope.legalForce : null;
  const chunks: PolicyChunk[] = [];
  const usedSlugs = new Map<string, number>();

  const nextSlug = (raw: string): string => {
    const base = slugifyAnchor(raw);
    const count = (usedSlugs.get(base) ?? 0) + 1;
    usedSlugs.set(base, count);
    return count === 1 ? base : `${base}-${count}`;
  };

  if (
    input.ruleScope &&
    input.ruleScope.kind === 'rule' &&
    input.ruleScope.review.status === 'reviewed' &&
    input.ruleScope.scope.quote
  ) {
    const quoteText = input.ruleScope.scope.quote.trim();
    const locator = input.ruleScope.scope.pinpoint || 'Scope';
    const anchorSlug = nextSlug(`scope-${locator}`);
    chunks.push({
      id: `${policy.id}::${anchorSlug}`,
      policyId: policy.id,
      sequence: chunks.length,
      sourceUrl,
      sourceContentHash,
      chunkHash: computeChunkHash(quoteText),
      reproductionTier: reproduction.tier,
      licenceLabel: reproduction.licenceLabel,
      headingPath: [policy.title, 'Scope and Application'],
      locator,
      anchorSlug,
      clauseKind: 'scope',
      themes: [...policy.themes],
      excerpt: boundPinpointExcerpt(quoteText),
      text: quoteText,
      tokenEstimate: estimateTokens(quoteText),
    });
  }

  for (const req of input.courtRequirements) {
    const body = `${req.actor}: ${req.modality.replace('_', ' ')} — ${req.action}\n\n"${req.source.quote}"`;
    const anchorSlug = nextSlug(req.source.locator || req.id);
    const clauseKind =
      req.modality === 'must_not'
        ? 'prohibition'
        : req.modality === 'must' || req.modality === 'will'
          ? 'obligation'
          : 'guidance';
    chunks.push({
      id: `${policy.id}::${anchorSlug}`,
      policyId: policy.id,
      sequence: chunks.length,
      sourceUrl: req.source.url || sourceUrl,
      sourceContentHash: req.source.contentHash || sourceContentHash,
      chunkHash: computeChunkHash(req.source.quote),
      reproductionTier: reproduction.tier,
      licenceLabel: reproduction.licenceLabel,
      headingPath: [policy.title, req.topics[0] ? req.topics[0] : 'Requirements'],
      locator: req.source.locator,
      anchorSlug,
      clauseKind,
      themes: [...policy.themes],
      excerpt: boundPinpointExcerpt(req.source.quote),
      text: body,
      tokenEstimate: estimateTokens(body),
    });
  }

  if (chunks.length === 0) {
    const paragraphs = (policy.content || policy.aiSummary || policy.description || '')
      .split(/\n{2,}/)
      .map((item) => item.trim())
      .filter((item) => item.length >= 20);
    const blocks = paragraphs.length > 0 ? paragraphs : [policy.description];
    blocks.forEach((paragraph, idx) => {
      const locator = blocks.length === 1 ? 'Overview' : `Section ${idx + 1}`;
      const anchorSlug = nextSlug(locator);
      chunks.push({
        id: `${policy.id}::${anchorSlug}`,
        policyId: policy.id,
        sequence: chunks.length,
        sourceUrl,
        sourceContentHash,
        chunkHash: computeChunkHash(paragraph),
        reproductionTier: reproduction.tier,
        licenceLabel: reproduction.licenceLabel,
        headingPath: [policy.title, locator],
        locator,
        anchorSlug,
        clauseKind: inferClauseKind(paragraph, [locator]),
        themes: [...policy.themes],
        excerpt: boundPinpointExcerpt(paragraph),
        text: paragraph,
        tokenEstimate: estimateTokens(paragraph),
      });
    });
  }

  const rawBundle: PolicyChunkBundle = {
    schemaVersion: 1,
    policyId: policy.id,
    policyTitle: policy.title,
    jurisdiction: policy.jurisdiction,
    policyType: policy.type,
    legalForce,
    sourceUrl,
    sourceContentHash,
    reproductionTier: reproduction.tier,
    licenceLabel: reproduction.licenceLabel,
    ...(reproduction.licenceUrl ? { licenceUrl: reproduction.licenceUrl } : {}),
    generatedAt: policy.verification?.checkedAt || '2026-12-03T00:00:00.000Z',
    chunkCount: chunks.length,
    chunks,
  };

  return sanitizeBundleForPublic(rawBundle);
}

async function readLocalCachedBundle(policyId: string): Promise<PolicyChunkBundle | null> {
  if (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers') {
    return null;
  }
  try {
    const filePath = path.join(
      process.cwd(),
      '.cache',
      'corpus',
      'public',
      `${policyId}.json`,
    );
    const raw = await readFile(filePath, 'utf8');
    return sanitizeBundleForPublic(JSON.parse(raw) as PolicyChunkBundle);
  } catch {
    return null;
  }
}

export async function getPublicPolicyChunkBundle(input: {
  policy: Policy;
  courtRequirements: readonly CourtRequirement[];
  ruleScope?: RuleScope;
  siteReuse: readonly SiteReuse[];
  overrides: readonly ChunkReuseOverride[];
  bindings?: CorpusCloudflareBindings;
}): Promise<PolicyChunkBundle> {
  const bindings = input.bindings ?? (await getCorpusBindings());
  const expectedHash = input.policy.verification?.source?.contentHash;

  if (bindings.r2) {
    try {
      const obj = await bindings.r2.get(`chunks/v1/${input.policy.id}.json`);
      if (obj) {
        const parsed = JSON.parse(await obj.text()) as PolicyChunkBundle;
        if (!expectedHash || parsed.sourceContentHash === expectedHash) {
          return sanitizeBundleForPublic(parsed);
        }
      }
    } catch (error) {
      console.warn(
        'R2 chunk read unavailable; falling back to local or synthesized bundle:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  const localBundle = await readLocalCachedBundle(input.policy.id);
  if (localBundle && (!expectedHash || localBundle.sourceContentHash === expectedHash)) {
    return localBundle;
  }

  return synthesizeBundleFromRegister(input);
}

export function formatChunkBundleAsJsonl(bundle: PolicyChunkBundle): string {
  return `${bundle.chunks.map((chunk) => JSON.stringify(chunk)).join('\n')}\n`;
}

export function formatChunkBundleAsMarkdown(bundle: PolicyChunkBundle): string {
  const lines = [
    '---',
    `policyId: ${bundle.policyId}`,
    `title: ${JSON.stringify(bundle.policyTitle)}`,
    `jurisdiction: ${bundle.jurisdiction}`,
    `policyType: ${bundle.policyType}`,
    `legalForce: ${bundle.legalForce ?? 'unknown'}`,
    `sourceUrl: ${bundle.sourceUrl}`,
    `sourceContentHash: ${bundle.sourceContentHash}`,
    `reproductionTier: ${bundle.reproductionTier}`,
    `licenceLabel: ${JSON.stringify(bundle.licenceLabel)}`,
    `chunkCount: ${bundle.chunkCount}`,
    `generatedAt: ${bundle.generatedAt}`,
    '---',
    '',
    `# ${bundle.policyTitle}`,
    '',
  ];

  for (const chunk of bundle.chunks) {
    lines.push(`## ${chunk.locator} {#chunk-${chunk.anchorSlug}}`);
    lines.push('');
    lines.push(
      `- Chunk ID: \`${chunk.id}\` · Kind: \`${chunk.clauseKind}\` · SHA-256: \`${chunk.chunkHash.slice(0, 16)}\``,
    );
    if (chunk.headingPath.length > 0) {
      lines.push(`- Section: ${chunk.headingPath.join(' › ')}`);
    }
    lines.push('');
    if (chunk.reproductionTier === 'verbatim_full' && chunk.text) {
      lines.push(chunk.text);
    } else {
      lines.push(`> ${chunk.excerpt}`);
      lines.push('');
      lines.push(`Full clause text: ${chunk.sourceUrl}`);
    }
    lines.push('');
  }

  lines.push('---');
  lines.push(
    'Policai is an unofficial register. Verify against the official source before relying on this record.',
  );
  lines.push('');
  return lines.join('\n');
}
