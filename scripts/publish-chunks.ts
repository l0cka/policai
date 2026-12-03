import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { cliRun, parseCli } from '../src/lib/cli-args';
import {
  EMBEDDING_DIMENSIONS,
  embedWithOllama,
  embedWithWorkersAiRest,
  evaluateEmbeddingParity,
} from '../src/lib/chunks/embeddings';
import type { PolicyChunkBundle } from '../src/lib/chunks/types';

const ROOT = process.cwd();
const CACHE_ROOT = path.join(ROOT, '.cache', 'corpus');
const PUBLIC_DIR = path.join(CACHE_ROOT, 'public');
const EMBEDDINGS_DIR = path.join(CACHE_ROOT, 'embeddings');

const PARITY_PROBES = [
  'Supreme Court of New South Wales prohibition on using generative AI for affidavits and witness statements.',
  'Australian Privacy Principle 1.7 automated decision making transparency disclosure in privacy policies.',
  'Commonwealth non-corporate entity mandatory accountability officer under the DTA AI in Government policy.',
  'NSW AI Assessment Framework mandatory assurance triggers for high-risk public sector systems.',
  'Voluntary AI Safety Standard guardrails for testing, monitoring, and human oversight.',
];

const FLAGS = {
  'dry-run': { type: 'boolean', help: 'validate local corpus and print upload plan without calling Cloudflare' },
  'calibrate-embeddings': { type: 'boolean', help: 'verify cosine parity (>= 0.995) between local Ollama bge-m3 and Workers AI' },
  'skip-vectorize': { type: 'boolean', help: 'upload R2 public bundles only' },
} as const;

interface StoredEmbeddings {
  policyId: string;
  sourceContentHash: string;
  model: string;
  dimensions: number;
  vectors: Array<{ chunkId: string; values: number[] }>;
}

async function putR2Object(input: {
  accountId: string;
  apiToken: string;
  bucket: string;
  key: string;
  body: string;
  contentType: string;
}): Promise<void> {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(input.accountId)}/r2/buckets/${encodeURIComponent(input.bucket)}/objects/${input.key}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${input.apiToken}`,
        'Content-Type': input.contentType,
      },
      body: input.body,
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`R2 PUT ${input.key} failed (${response.status}): ${detail.slice(0, 200)}`);
  }
}

async function upsertVectorizeBatch(input: {
  accountId: string;
  apiToken: string;
  indexName: string;
  ndjson: string;
}): Promise<void> {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(input.accountId)}/vectorize/v2/indexes/${encodeURIComponent(input.indexName)}/upsert`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiToken}`,
        'Content-Type': 'application/x-ndjson',
      },
      body: input.ndjson,
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Vectorize upsert failed (${response.status}): ${detail.slice(0, 200)}`);
  }
}

async function main() {
  const { values } = cliRun(
    parseCli('npm run publish:chunks --', FLAGS, process.argv.slice(2)),
  );
  const dryRun = values['dry-run'];
  const calibrate = values['calibrate-embeddings'];
  const skipVectorize = values['skip-vectorize'];

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? '';
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim() ?? '';
  const bucket = process.env.POLICAI_CORPUS_R2_BUCKET?.trim() || 'policai-corpus';
  const indexName = process.env.POLICAI_VECTORIZE_INDEX?.trim() || 'policai-chunks';

  if (calibrate) {
    if (!accountId || !apiToken) {
      throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required for --calibrate-embeddings');
    }
    const [ollamaVecs, workersVecs] = await Promise.all([
      embedWithOllama({ texts: PARITY_PROBES }),
      embedWithWorkersAiRest({ texts: PARITY_PROBES, accountId, apiToken }),
    ]);
    const parity = evaluateEmbeddingParity(ollamaVecs, workersVecs);
    console.log(JSON.stringify({ calibration: parity }, null, 2));
    if (!parity.passed) {
      throw new Error(
        `Embedding parity below threshold (${parity.minCosine.toFixed(4)} < ${parity.threshold}); embed chunks via --embed-workers-ai instead`,
      );
    }
    return;
  }

  let files: string[];
  try {
    files = (await readdir(PUBLIC_DIR)).filter((f) => f.endsWith('.json')).sort();
  } catch {
    console.log('publish-chunks: no local bundles in .cache/corpus/public yet.');
    return;
  }

  const bundles: PolicyChunkBundle[] = [];
  const corpusLines: string[] = [];
  for (const file of files) {
    const raw = await readFile(path.join(PUBLIC_DIR, file), 'utf8');
    const bundle = JSON.parse(raw) as PolicyChunkBundle;
    bundles.push(bundle);
    for (const chunk of bundle.chunks) {
      corpusLines.push(JSON.stringify(chunk));
    }
  }

  const vectorRows: string[] = [];
  if (!skipVectorize) {
    for (const bundle of bundles) {
      try {
        const embRaw = await readFile(
          path.join(EMBEDDINGS_DIR, `${bundle.policyId}.json`),
          'utf8',
        );
        const emb = JSON.parse(embRaw) as StoredEmbeddings;
        const chunkById = new Map(bundle.chunks.map((c) => [c.id, c]));
        for (const vec of emb.vectors) {
          const chunk = chunkById.get(vec.chunkId);
          if (!chunk || vec.values.length !== EMBEDDING_DIMENSIONS) continue;
          const vectorId = createHash('sha256').update(chunk.id).digest('hex').slice(0, 48);
          vectorRows.push(
            JSON.stringify({
              id: vectorId,
              values: vec.values,
              metadata: {
                chunkId: chunk.id,
                policyId: bundle.policyId,
                jurisdiction: bundle.jurisdiction,
                policyType: bundle.policyType,
                legalForce: bundle.legalForce ?? 'unknown',
                clauseKind: chunk.clauseKind,
                reproductionTier: chunk.reproductionTier,
              },
            }),
          );
        }
      } catch {
        continue;
      }
    }
  }

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          bucket,
          indexName,
          bundles: bundles.length,
          totalChunks: corpusLines.length,
          vectorRows: vectorRows.length,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (!accountId || !apiToken) {
    throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required to publish');
  }

  for (const bundle of bundles) {
    await putR2Object({
      accountId,
      apiToken,
      bucket,
      key: `chunks/v1/${bundle.policyId}.json`,
      body: JSON.stringify(bundle),
      contentType: 'application/json; charset=utf-8',
    });
  }
  await putR2Object({
    accountId,
    apiToken,
    bucket,
    key: 'chunks/v1/corpus.jsonl',
    body: `${corpusLines.join('\n')}\n`,
    contentType: 'application/x-ndjson; charset=utf-8',
  });

  const BATCH_SIZE = 200;
  for (let i = 0; i < vectorRows.length; i += BATCH_SIZE) {
    await upsertVectorizeBatch({
      accountId,
      apiToken,
      indexName,
      ndjson: `${vectorRows.slice(i, i + BATCH_SIZE).join('\n')}\n`,
    });
  }

  console.log(
    `publish-chunks: uploaded ${bundles.length} bundles (${corpusLines.length} chunks) to R2/${bucket} and upserted ${vectorRows.length} vectors to Vectorize/${indexName}`,
  );
}

main().catch((error) => {
  console.error('publish-chunks: fatal', error);
  process.exitCode = 1;
});
