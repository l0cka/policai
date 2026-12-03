export const EMBEDDING_MODEL_WORKERS_AI = '@cf/baai/bge-m3';
export const EMBEDDING_MODEL_OLLAMA = 'bge-m3';
export const EMBEDDING_DIMENSIONS = 1024;
export const PARITY_COSINE_THRESHOLD = 0.995;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function resolveLoopbackOllamaOrigin(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' || !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`Refusing non-loopback Ollama URL: ${rawUrl}`);
  }
  return parsed.origin;
}

export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  if (left.length !== right.length || left.length === 0) {
    throw new Error(`Vector dimension mismatch (${left.length} vs ${right.length})`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < left.length; i++) {
    dot += left[i] * right[i];
    normA += left[i] * left[i];
    normB += right[i] * right[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function embedWithOllama(input: {
  texts: readonly string[];
  baseUrl?: string;
  model?: string;
  fetchImpl?: typeof fetch;
}): Promise<number[][]> {
  if (input.texts.length === 0) return [];
  const origin = resolveLoopbackOllamaOrigin(
    input.baseUrl ?? process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
  );
  const model = input.model ?? EMBEDDING_MODEL_OLLAMA;
  const fetchImpl = input.fetchImpl ?? fetch;

  const response = await fetchImpl(`${origin}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      input: [...input.texts],
      keep_alive: '2m',
    }),
    redirect: 'error',
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Ollama embed failed (${response.status}): ${detail.slice(0, 200)}`);
  }
  const payload = (await response.json()) as { embeddings?: number[][] };
  if (!Array.isArray(payload.embeddings) || payload.embeddings.length !== input.texts.length) {
    throw new Error('Ollama embed returned an unexpected vector count');
  }
  return payload.embeddings;
}

export async function embedWithWorkersAiRest(input: {
  texts: readonly string[];
  accountId: string;
  apiToken: string;
  model?: string;
  fetchImpl?: typeof fetch;
}): Promise<number[][]> {
  if (input.texts.length === 0) return [];
  const model = input.model ?? EMBEDDING_MODEL_WORKERS_AI;
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(input.accountId)}/ai/run/${model}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: [...input.texts] }),
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Cloudflare Workers AI embed failed (${response.status}): ${detail.slice(0, 200)}`);
  }
  const payload = (await response.json()) as {
    success?: boolean;
    result?: { data?: number[][] };
  };
  const vectors = payload.result?.data;
  if (!payload.success || !Array.isArray(vectors) || vectors.length !== input.texts.length) {
    throw new Error('Cloudflare Workers AI embed returned an unexpected payload');
  }
  return vectors;
}

export interface ParityCalibrationResult {
  passed: boolean;
  minCosine: number;
  meanCosine: number;
  samples: number;
  threshold: number;
}

export function evaluateEmbeddingParity(
  ollamaVectors: readonly (readonly number[])[],
  workersAiVectors: readonly (readonly number[])[],
  threshold: number = PARITY_COSINE_THRESHOLD,
): ParityCalibrationResult {
  if (ollamaVectors.length !== workersAiVectors.length || ollamaVectors.length === 0) {
    throw new Error('Calibration requires equal non-empty vector sets');
  }
  const scores = ollamaVectors.map((vec, i) =>
    cosineSimilarity(vec, workersAiVectors[i]),
  );
  const minCosine = Math.min(...scores);
  const meanCosine = scores.reduce((sum, v) => sum + v, 0) / scores.length;
  return {
    passed: minCosine >= threshold,
    minCosine,
    meanCosine,
    samples: scores.length,
    threshold,
  };
}
