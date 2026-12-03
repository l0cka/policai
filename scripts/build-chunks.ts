import { mkdir, readFile, writeFile } from 'node:fs/promises';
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
import {
  extractStructuredMarkdown,
  extractStructuredRetrievedSource,
} from '../src/lib/chunks/structured-extract';
import type {
  ChunkDiffsFile,
  ChunkReuseOverride,
  ChunksManifest,
  PolicyChunkBundle,
} from '../src/lib/chunks/types';
import { retrieveSource } from '../src/lib/pipeline/fetch';
import { createRegisterAuditGate } from '../src/lib/register-audit';
import type { RuleScope } from '../src/lib/rule-finder/scope';
import type { SiteReuse } from '../src/lib/watch-coverage/site-reuse';
import type { Policy } from '../src/types';

const ROOT = process.cwd();
const CACHE_ROOT = path.join(ROOT, '.cache', 'corpus');
const PRIVATE_DIR = path.join(CACHE_ROOT, 'private');
const PUBLIC_DIR = path.join(CACHE_ROOT, 'public');
const EMBEDDINGS_DIR = path.join(CACHE_ROOT, 'embeddings');

const FLAGS = {
  policy: { type: 'string', value: '<policy-id>', help: 'chunk one verified register policy' },
  all: { type: 'boolean', help: 'chunk all verified register policies' },
  'from-register': { type: 'boolean', help: 'chunk editorial register content offline without network retrieval' },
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

  const [policies, siteReuse, overrides, ruleScopes, manifest, diffsFile] =
    await Promise.all([
      readJsonFile<Policy[]>(path.join(ROOT, 'data', 'policies.json'), []),
      readJsonFile<SiteReuse[]>(path.join(ROOT, 'data', 'site-reuse.json'), []),
      readJsonFile<ChunkReuseOverride[]>(
        path.join(ROOT, 'data', 'chunk-reuse-overrides.json'),
        [],
      ),
      readJsonFile<RuleScope[]>(path.join(ROOT, 'data', 'rule-scope.json'), []),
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
  const manifestByPolicy = new Map(
    manifest.entries.map((entry) => [entry.policyId, entry]),
  );

  let targets = policies.filter((policy) =>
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
  let processed = 0;
  let skipped = 0;
  let failed = 0;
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
    const scope = scopeByPolicy.get(policy.id);
    const legalForce = scope?.kind === 'rule' ? scope.legalForce : null;

    try {
      const document = fromRegister
        ? extractStructuredMarkdown(
            `# ${policy.title}\n\n${policy.content || policy.aiSummary || policy.description}`,
            policy.title,
          )
        : await (async () => {
            const retrieved = await retrieveSource(sourceUrl, {
              gate: gate!,
              hashLinkedDocuments: true,
            });
            const actualHash = retrieved.evidence.contentHash;
            if (actualHash && actualHash !== expectedHash) {
              throw new Error(
                `Source hash drift (${actualHash.slice(0, 12)} !== verified ${expectedHash.slice(0, 12)}); review source first`,
              );
            }
            return extractStructuredRetrievedSource(retrieved, sourceUrl, policy.title);
          })();

      if (document.blocks.length === 0) {
        skipped += 1;
        console.warn(`SKIP ${policy.id}: extracted 0 structured blocks`);
        continue;
      }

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

      const previousPublic = await readExistingPublicBundle(policy.id);
      if (
        previousPublic &&
        previousPublic.sourceContentHash !== expectedHash
      ) {
        diffsFile.diffs[policy.id] = diffChunkBundles(
          previousPublic,
          chunked.publicBundle,
          now,
        );
      }

      manifestByPolicy.set(policy.id, chunked.manifestEntry);
      processed += 1;
      totalChunks += chunked.publicBundle.chunkCount;

      if (!dryRun) {
        await writeFile(
          path.join(PRIVATE_DIR, `${policy.id}.json`),
          `${JSON.stringify(chunked.privateBundle, null, 2)}\n`,
          'utf8',
        );
        await writeFile(
          path.join(PUBLIC_DIR, `${policy.id}.json`),
          `${JSON.stringify(chunked.publicBundle, null, 2)}\n`,
          'utf8',
        );

        if (embedOllama || embedWorkersAi) {
          const texts = chunked.embeddingInputs.map((item) => item.contextualText);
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
            vectors: chunked.embeddingInputs.map((item, idx) => ({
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
        `OK   ${policy.id} (${chunked.publicBundle.chunkCount} chunks, ${reproduction.tier}, ${reproduction.licenceLabel})`,
      );
    } catch (error) {
      failed += 1;
      console.error(
        `FAIL ${policy.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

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

  if (!dryRun && processed > 0) {
    await writeJsonFile(
      path.join(ROOT, 'data', 'chunks-manifest.json'),
      nextManifest,
    );
    await writeJsonFile(
      path.join(ROOT, 'data', 'chunk-diffs.json'),
      diffsFile,
    );
  }

  console.log(
    `build-chunks: processed=${processed}, skipped=${skipped}, failed=${failed}, chunks=${totalChunks}, dryRun=${dryRun}`,
  );
  if (failed > 0 && processed === 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('build-chunks: fatal', error);
  process.exitCode = 1;
});
