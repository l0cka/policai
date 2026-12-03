import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cliRun, parseCli } from '../src/lib/cli-args';
import { readJsonFile, writeJsonFile } from '../src/lib/file-store';
import { chunkStructuredDocument } from '../src/lib/chunks/chunker';
import { diffChunkBundles } from '../src/lib/chunks/diff';
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL_WORKERS_AI,
  embedWithOllama,
  embedWithWorkersAiRest,
} from '../src/lib/chunks/embeddings';
import { resolveChunkReproductionTier } from '../src/lib/chunks/licence';
import { synthesizeBundleFromRegister } from '../src/lib/chunks/store';
import { extractStructuredRetrievedSource } from '../src/lib/chunks/structured-extract';
import type {
  ChunkDiffsFile,
  ChunkManifestEntry,
  ChunkReuseOverride,
  ChunksManifest,
  PolicyChunkBundle,
} from '../src/lib/chunks/types';
import { retrieveSource } from '../src/lib/pipeline/fetch';
import { createRegisterAuditGate } from '../src/lib/register-audit';
import type { RuleScope } from '../src/lib/rule-finder/scope';
import { reuseForUrl, type SiteReuse } from '../src/lib/watch-coverage/site-reuse';
import type { CourtRequirement, Policy } from '../src/types';

const ROOT = process.cwd();
const CACHE_ROOT = path.join(ROOT, '.cache', 'corpus');
const PRIVATE_DIR = path.join(CACHE_ROOT, 'private');
const PUBLIC_DIR = path.join(CACHE_ROOT, 'public');
const EMBEDDINGS_DIR = path.join(CACHE_ROOT, 'embeddings');

const FLAGS = {
  policy: { type: 'string', value: '<policy-id>', help: 'chunk one verified register policy' },
  all: { type: 'boolean', help: 'chunk all verified register policies' },
  'from-register': { type: 'boolean', help: 'build only from verified court requirements and reviewed scope quotes without network retrieval' },
  'embed-ollama': { type: 'boolean', help: 'generate 1024-dim bge-m3 embeddings via local loopback Ollama' },
  'embed-workers-ai': { type: 'boolean', help: 'generate 1024-dim bge-m3 embeddings via Cloudflare Workers AI' },
  'dry-run': { type: 'boolean', help: 'compute chunks without writing manifest or cache files' },
  limit: { type: 'string', value: '<n>', help: 'maximum number of policies to process' },
} as const;

interface StoredEmbeddings {
  policyId: string;
  sourceContentHash: string;
  model: string;
  dimensions: number;
  vectors: Array<{ chunkId: string; values: number[] }>;
}

async function readExistingPublicBundle(
  policyId: string,
): Promise<PolicyChunkBundle | null> {
  try {
    const raw = await readFile(path.join(PUBLIC_DIR, `${policyId}.json`), 'utf8');
    return JSON.parse(raw) as PolicyChunkBundle;
  } catch {
    return null;
  }
}

async function removePolicyCache(policyId: string): Promise<void> {
  await Promise.all([
    rm(path.join(PRIVATE_DIR, `${policyId}.json`), { force: true }),
    rm(path.join(PUBLIC_DIR, `${policyId}.json`), { force: true }),
    rm(path.join(EMBEDDINGS_DIR, `${policyId}.json`), { force: true }),
  ]);
}

function manifestEntryFromBundle(bundle: PolicyChunkBundle): ChunkManifestEntry {
  return {
    policyId: bundle.policyId,
    sourceContentHash: bundle.sourceContentHash,
    reproductionTier: bundle.reproductionTier,
    ...(bundle.origin ? { origin: bundle.origin } : {}),
    licenceLabel: bundle.licenceLabel,
    chunkCount: bundle.chunkCount,
    generatedAt: bundle.generatedAt,
    outline: bundle.chunks.map((chunk) => ({
      chunkId: chunk.id,
      anchorSlug: chunk.anchorSlug,
      locator: chunk.locator,
      headingPath: [...chunk.headingPath],
      clauseKind: chunk.clauseKind,
    })),
  };
}

function buildEmbeddingInputs(bundle: PolicyChunkBundle): Array<{
  chunkId: string;
  contextualText: string;
}> {
  return bundle.chunks.map((chunk) => {
    const headerParts = [
      bundle.jurisdiction.toUpperCase(),
      bundle.policyTitle,
      bundle.legalForce ?? bundle.policyType,
      ...(chunk.headingPath.length > 0 ? [chunk.headingPath.join(' > ')] : []),
      chunk.locator,
    ];
    return {
      chunkId: chunk.id,
      contextualText: `[${headerParts.join(' | ')}]\n\n${chunk.text ?? chunk.excerpt}`,
    };
  });
}

async function main() {
  const { values } = cliRun(
    parseCli('npm run build:chunks --', FLAGS, process.argv.slice(2)),
  );
  const policyIdFlag = values.policy;
  const runAll = values.all;
  const fromRegister = values['from-register'];
  const embedOllama = values['embed-ollama'];
  const embedWorkersAi = values['embed-workers-ai'];
  const dryRun = values['dry-run'];
  const limit = values.limit ? Number(values.limit) : undefined;

  if (!policyIdFlag && !runAll) {
    throw new Error('Specify either --policy=<policy-id> or --all');
  }
  if (limit !== undefined && (!Number.isInteger(limit) || limit <= 0)) {
    throw new Error('--limit must be a positive integer');
  }

  const [policies, siteReuse, overrides, ruleScopes, courtRequirements, manifest, diffsFile] =
    await Promise.all([
      readJsonFile<Policy[]>(path.join(ROOT, 'data', 'policies.json'), []),
      readJsonFile<SiteReuse[]>(path.join(ROOT, 'data', 'site-reuse.json'), []),
      readJsonFile<ChunkReuseOverride[]>(
        path.join(ROOT, 'data', 'chunk-reuse-overrides.json'),
        [],
      ),
      readJsonFile<RuleScope[]>(path.join(ROOT, 'data', 'rule-scope.json'), []),
      readJsonFile<CourtRequirement[]>(
        path.join(ROOT, 'data', 'court-requirements.json'),
        [],
      ),
      readJsonFile<ChunksManifest>(
        path.join(ROOT, 'data', 'chunks-manifest.json'),
        {
          schemaVersion: 1,
          generatedAt: new Date().toISOString(),
          embeddingModel: EMBEDDING_MODEL_WORKERS_AI,
          embeddingDimensions: EMBEDDING_DIMENSIONS,
          entries: [],
        },
      ),
      readJsonFile<ChunkDiffsFile>(
        path.join(ROOT, 'data', 'chunk-diffs.json'),
        { schemaVersion: 1, generatedAt: new Date().toISOString(), diffs: {} },
      ),
    ]);

  const scopeByPolicy = new Map(ruleScopes.map((scope) => [scope.policyId, scope]));
  const reqsByPolicy = new Map<string, CourtRequirement[]>();
  for (const req of courtRequirements) {
    if (req.verification?.status !== 'verified') continue;
    const list = reqsByPolicy.get(req.policyId) ?? [];
    list.push(req);
    reqsByPolicy.set(req.policyId, list);
  }

  const manifestByPolicy = new Map(
    runAll ? [] : manifest.entries.map((entry) => [entry.policyId, entry]),
  );

  let targets = policies.filter(
    (policy) =>
      policy.status !== 'trashed' &&
      policy.verification?.status === 'verified' &&
      Boolean(policy.verification?.source?.contentHash),
  );
  if (policyIdFlag) {
    targets = targets.filter((policy) => policy.id === policyIdFlag);
    if (targets.length === 0) {
      throw new Error(`No verified policy with contentHash found for id: ${policyIdFlag}`);
    }
  }
  if (limit !== undefined) {
    targets = targets.slice(0, limit);
  }

  if (!dryRun) {
    await Promise.all([
      mkdir(PRIVATE_DIR, { recursive: true }),
      mkdir(PUBLIC_DIR, { recursive: true }),
      mkdir(EMBEDDINGS_DIR, { recursive: true }),
    ]);
  }

  const gate = fromRegister ? null : createRegisterAuditGate();
  const now = new Date().toISOString();
  let sourceProcessed = 0;
  let verifiedFallbackProcessed = 0;
  let skipped = 0;
  let totalChunks = 0;

  for (const policy of targets) {
    const sourceUrl = policy.verification.source.url || policy.sourceUrl;
    const expectedHash = policy.verification.source.contentHash!;
    const reproduction = resolveChunkReproductionTier({
      policyId: policy.id,
      sourceUrl,
      siteReuse,
      overrides,
    });
    const reuse = reuseForUrl(siteReuse, sourceUrl);
    const scope = scopeByPolicy.get(policy.id);
    const legalForce = scope?.kind === 'rule' ? scope.legalForce : null;
    const verifiedReqs = (reqsByPolicy.get(policy.id) ?? []).filter(
      (req) => !expectedHash || req.source.contentHash === expectedHash,
    );

    let privateBundle: PolicyChunkBundle | null = null;
    let publicBundle: PolicyChunkBundle | null = null;
    let embeddingInputs: Array<{ chunkId: string; contextualText: string }> = [];
    let manifestEntry: ChunkManifestEntry | null = null;

    if (!fromRegister && reuse?.status !== 'refused') {
      try {
        const retrieved = await retrieveSource(sourceUrl, {
          gate: gate!,
          hashLinkedDocuments: true,
          destinationPolicy: 'public-https',
          timeoutMs: 30_000,
          attempts: 1,
        });
        const document = await extractStructuredRetrievedSource(
          retrieved,
          sourceUrl,
          policy.title,
        );
        if (document.blocks.length > 0) {
          const chunked = chunkStructuredDocument({
            policyId: policy.id,
            policyTitle: policy.title,
            jurisdiction: policy.jurisdiction,
            policyType: policy.type,
            legalForce,
            themes: policy.themes,
            sourceUrl,
            sourceContentHash: expectedHash,
            reproduction,
            document,
            generatedAt: now,
          });
          if (chunked.publicBundle.chunkCount > 0) {
            privateBundle = chunked.privateBundle;
            publicBundle = chunked.publicBundle;
            embeddingInputs = chunked.embeddingInputs;
            manifestEntry = chunked.manifestEntry;
            sourceProcessed += 1;
          }
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.warn(`LIVE_MISS ${policy.id}: ${msg.slice(0, 120)}`);
      }
    }

    if (!publicBundle) {
      const verifiedBundle = synthesizeBundleFromRegister({
        policy,
        courtRequirements: verifiedReqs,
        ruleScope: scope,
        siteReuse,
        overrides,
      });
      if (verifiedBundle.chunkCount > 0) {
        privateBundle = verifiedBundle;
        publicBundle = verifiedBundle;
        embeddingInputs = buildEmbeddingInputs(verifiedBundle);
        manifestEntry = manifestEntryFromBundle(verifiedBundle);
        verifiedFallbackProcessed += 1;
      }
    }

    if (!publicBundle || !privateBundle || !manifestEntry) {
      skipped += 1;
      manifestByPolicy.delete(policy.id);
      if (!dryRun) {
        await removePolicyCache(policy.id);
      }
      console.log(
        `SKIP ${policy.id} (${reuse?.status === 'refused' ? 'site refuses Policai' : 'no official sections or verified clauses'})`,
      );
      continue;
    }

    const previousPublic = await readExistingPublicBundle(policy.id);
    if (
      previousPublic &&
      previousPublic.sourceContentHash !== expectedHash
    ) {
      diffsFile.diffs[policy.id] = diffChunkBundles(
        previousPublic,
        publicBundle,
        now,
      );
    }

    manifestByPolicy.set(policy.id, manifestEntry);
    totalChunks += publicBundle.chunkCount;

    if (!dryRun) {
      await writeFile(
        path.join(PRIVATE_DIR, `${policy.id}.json`),
        `${JSON.stringify(privateBundle, null, 2)}\n`,
        'utf8',
      );
      await writeFile(
        path.join(PUBLIC_DIR, `${policy.id}.json`),
        `${JSON.stringify(publicBundle, null, 2)}\n`,
        'utf8',
      );

      if (embedOllama || embedWorkersAi) {
        const texts = embeddingInputs.map((item) => item.contextualText);
        const vectors = embedWorkersAi
          ? await embedWithWorkersAiRest({
              texts,
              accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? '',
              apiToken: process.env.CLOUDFLARE_API_TOKEN ?? '',
            })
          : await embedWithOllama({ texts });
        const stored: StoredEmbeddings = {
          policyId: policy.id,
          sourceContentHash: expectedHash,
          model: EMBEDDING_MODEL_WORKERS_AI,
          dimensions: EMBEDDING_DIMENSIONS,
          vectors: embeddingInputs.map((item, idx) => ({
            chunkId: item.chunkId,
            values: vectors[idx],
          })),
        };
        await writeFile(
          path.join(EMBEDDINGS_DIR, `${policy.id}.json`),
          `${JSON.stringify(stored)}\n`,
          'utf8',
        );
      }
    }

    console.log(
      `OK   ${policy.id} (${publicBundle.chunkCount} chunks, ${publicBundle.origin}, ${reproduction.tier}, ${reproduction.licenceLabel})`,
    );
  }

  if (!dryRun) {
    const nextManifest: ChunksManifest = {
      schemaVersion: 1,
      generatedAt: now,
      embeddingModel: EMBEDDING_MODEL_WORKERS_AI,
      embeddingDimensions: EMBEDDING_DIMENSIONS,
      entries: [...manifestByPolicy.values()].sort((a, b) =>
        a.policyId.localeCompare(b.policyId),
      ),
    };
    diffsFile.generatedAt = now;
    await writeJsonFile(path.join(ROOT, 'data', 'chunks-manifest.json'), nextManifest);
    await writeJsonFile(path.join(ROOT, 'data', 'chunk-diffs.json'), diffsFile);
  }

  console.log(
    `build-chunks: source=${sourceProcessed}, verified_clauses=${verifiedFallbackProcessed}, skipped=${skipped}, chunks=${totalChunks}, dryRun=${dryRun}`,
  );
}

main().catch((error) => {
  console.error('build-chunks: fatal', error);
  process.exitCode = 1;
});
