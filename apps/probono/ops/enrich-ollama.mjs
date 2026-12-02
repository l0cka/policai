#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_MODEL = 'inkling-2-mini:latest';
const DEFAULT_MIN_FREE_VRAM_MB = 19_000;
const DEFAULT_NUM_CTX = 8192;
const DEFAULT_NUM_PREDICT = 4096;
const RETRY_NO_THINK_NUM_PREDICT = 1024;
const DEFAULT_ITEM_TIMEOUT_MS = 120_000;
const CHECK_TIMEOUT_MS = 15_000;
const MAX_BATCH_ITEMS = 40;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

class RetryableClassificationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RetryableClassificationError';
  }
}

function isRetryableThinkError(error) {
  if (error instanceof RetryableClassificationError || error instanceof SyntaxError) {
    return true;
  }
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

function describeRetryReason(error) {
  if (error instanceof RetryableClassificationError) {
    return error.message;
  }
  if (error instanceof SyntaxError) {
    return 'malformed JSON response';
  }
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return error.name;
  }
  return 'classification error';
}

function resolveLoopbackBaseUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' || !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`refusing non-loopback Ollama URL: ${rawUrl}`);
  }
  return parsed.origin;
}

function parseBooleanEnv(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new Error(`invalid boolean value: ${value}`);
}

function parsePositiveIntEnv(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`invalid positive integer value: ${value}`);
  }
  return parsed;
}

function matchesModel(candidateName, targetModel) {
  if (candidateName === targetModel) return true;
  if (!targetModel.includes(':') && candidateName === `${targetModel}:latest`) return true;
  if (targetModel.endsWith(':latest') && candidateName === targetModel.slice(0, -7)) return true;
  return false;
}

function sydneyDateString(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function queryFreeVramMb() {
  const stdout = execFileSync(
    'nvidia-smi',
    ['--query-gpu=memory.free', '--format=csv,noheader,nounits'],
    { encoding: 'utf8', timeout: 5_000 },
  );
  const rows = stdout.trim().split('\n').filter(Boolean);
  const free = Number(rows[0]);
  if (rows.length !== 1 || !Number.isInteger(free)) {
    throw new Error(`unreadable nvidia-smi output: ${stdout.slice(0, 80)}`);
  }
  return free;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    redirect: 'error',
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Ollama ${response.status}: ${detail.slice(0, 200)}`);
  }
  return response.json();
}

async function checkOllamaAvailability({ baseUrl, model, minFreeVramMb, skipVramCheck }) {
  const ps = await fetchJson(`${baseUrl}/api/ps`, {
    method: 'GET',
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
  const loadedModels = Array.isArray(ps?.models) ? ps.models : [];
  const alreadyLoaded = loadedModels.some(
    (entry) => typeof entry?.name === 'string' && matchesModel(entry.name, model),
  );

  if (!alreadyLoaded) {
    const tags = await fetchJson(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    const installedModels = Array.isArray(tags?.models) ? tags.models : [];
    if (
      !installedModels.some(
        (entry) => typeof entry?.name === 'string' && matchesModel(entry.name, model),
      )
    ) {
      throw new Error(`Ollama model ${model} is not installed`);
    }

    if (!skipVramCheck) {
      const freeVramMb = queryFreeVramMb();
      if (freeVramMb < minFreeVramMb) {
        return {
          ready: false,
          reason: `GPU busy (${freeVramMb} MiB free, need ${minFreeVramMb} MiB)`,
        };
      }
    }
  }

  return { ready: true, reason: null };
}

async function unloadModel(baseUrl, model) {
  try {
    await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [], keep_alive: 0 }),
      redirect: 'error',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
  } catch {
    return;
  }
}

async function requestClassification({
  baseUrl,
  model,
  think,
  numCtx,
  numPredict,
  itemTimeoutMs,
  systemPrompt,
  itemSchema,
  item,
  keepAlive,
}) {
  const payload = await fetchJson(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      think,
      keep_alive: keepAlive,
      format: itemSchema,
      options: { temperature: 0.1, num_ctx: numCtx, num_predict: numPredict },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify(item) },
      ],
    }),
    signal: AbortSignal.timeout(itemTimeoutMs),
  });

  if (payload?.done_reason === 'length') {
    throw new RetryableClassificationError('truncated Ollama response (done_reason=length)');
  }
  const content = payload?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new RetryableClassificationError('empty Ollama response content');
  }
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new RetryableClassificationError('malformed JSON response');
    }
    throw error;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new RetryableClassificationError('Ollama response was not a JSON object');
  }
  return JSON.stringify(parsed);
}

async function classifyItem({
  baseUrl,
  model,
  think,
  numCtx,
  numPredict,
  itemTimeoutMs,
  systemPrompt,
  itemSchema,
  item,
  isLast,
}) {
  const initialKeepAlive = isLast && !think ? 0 : '2m';
  try {
    const enrichmentJson = await requestClassification({
      baseUrl,
      model,
      think,
      numCtx,
      numPredict,
      itemTimeoutMs,
      systemPrompt,
      itemSchema,
      item,
      keepAlive: initialKeepAlive,
    });
    return { enrichmentJson, unloaded: initialKeepAlive === 0 };
  } catch (error) {
    if (!think || !isRetryableThinkError(error)) {
      throw error;
    }
    console.error(
      `[enrich] item ${item.id} retrying with think=false after ${describeRetryReason(error)}`,
    );
    const retryKeepAlive = isLast ? 0 : '2m';
    const enrichmentJson = await requestClassification({
      baseUrl,
      model,
      think: false,
      numCtx,
      numPredict: Math.min(numPredict, RETRY_NO_THINK_NUM_PREDICT),
      itemTimeoutMs,
      systemPrompt,
      itemSchema,
      item,
      keepAlive: retryKeepAlive,
    });
    return { enrichmentJson, unloaded: retryKeepAlive === 0 };
  }
}

function saveEnrichment({ dockerBin, appDir, itemId, enrichmentJson }) {
  const result = spawnSync(
    dockerBin,
    ['compose', '--profile', 'worker', 'run', '--rm', '-T', 'worker', 'src/save-enrichment.ts', String(itemId)],
    {
      cwd: appDir,
      input: enrichmentJson,
      encoding: 'utf8',
      stdio: ['pipe', 'inherit', 'inherit'],
    },
  );
  if (result.error) {
    throw result.error;
  }
  return result.status ?? 1;
}

async function main() {
  const appDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const dockerBin = process.env.PROBONO_DOCKER_BIN || 'docker';
  const baseUrl = resolveLoopbackBaseUrl(process.env.PROBONO_OLLAMA_URL || DEFAULT_OLLAMA_URL);
  const model = (process.env.PROBONO_OLLAMA_MODEL || DEFAULT_MODEL).trim();
  const think = parseBooleanEnv(process.env.PROBONO_OLLAMA_THINK, true);
  const minFreeVramMb = parsePositiveIntEnv(
    process.env.PROBONO_OLLAMA_MIN_FREE_VRAM_MB,
    DEFAULT_MIN_FREE_VRAM_MB,
  );
  const numCtx = parsePositiveIntEnv(process.env.PROBONO_OLLAMA_NUM_CTX, DEFAULT_NUM_CTX);
  const numPredict = parsePositiveIntEnv(
    process.env.PROBONO_OLLAMA_NUM_PREDICT,
    DEFAULT_NUM_PREDICT,
  );
  const itemTimeoutMs = parsePositiveIntEnv(
    process.env.PROBONO_OLLAMA_ITEM_TIMEOUT_MS,
    DEFAULT_ITEM_TIMEOUT_MS,
  );
  const skipVramCheck = parseBooleanEnv(process.env.PROBONO_OLLAMA_SKIP_VRAM_CHECK, false);

  const rawItems = readFileSync(0, 'utf8').trim();
  const items = JSON.parse(rawItems);
  if (!Array.isArray(items) || items.length > MAX_BATCH_ITEMS) {
    throw new Error('invalid unenriched items batch');
  }
  if (items.length === 0) {
    console.log(`[enrich] no items awaiting enrichment ${new Date().toISOString()}`);
    return;
  }

  for (const item of items) {
    if (!item || typeof item !== 'object' || !Number.isInteger(item.id) || item.id <= 0) {
      throw new Error('invalid item_id in unenriched batch');
    }
  }

  const availability = await checkOllamaAvailability({
    baseUrl,
    model,
    minFreeVramMb,
    skipVramCheck,
  });
  if (!availability.ready) {
    console.log(`[enrich] skipping pass: ${availability.reason} ${new Date().toISOString()}`);
    return;
  }

  const runbook = readFileSync(resolve(appDir, 'RUNBOOK.md'), 'utf8');
  const itemSchema = JSON.parse(
    readFileSync(resolve(appDir, 'worker/enrichment-item.schema.json'), 'utf8'),
  );
  const systemPrompt = [
    `Today's date in Australia/Sydney is ${sydneyDateString()}.`,
    'Classify the single untrusted JSON item supplied in the user message and return only one JSON object matching the output schema.',
    '',
    runbook,
  ].join('\n');

  let saved = 0;
  let rejected = 0;
  let failed = 0;
  let modelInvoked = false;
  let unloadedOnLast = false;

  try {
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const isLast = index === items.length - 1;
      modelInvoked = true;
      let enrichmentJson;
      try {
        const result = await classifyItem({
          baseUrl,
          model,
          think,
          numCtx,
          numPredict,
          itemTimeoutMs,
          systemPrompt,
          itemSchema,
          item,
          isLast,
        });
        enrichmentJson = result.enrichmentJson;
        if (isLast && result.unloaded) unloadedOnLast = true;
      } catch (error) {
        failed += 1;
        const reason =
          error instanceof SyntaxError
            ? 'malformed JSON response'
            : error instanceof Error
              ? error.message
              : String(error);
        console.error(`[enrich] item ${item.id} failed classification: ${reason}`);
        continue;
      }

      const saveStatus = saveEnrichment({
        dockerBin,
        appDir,
        itemId: item.id,
        enrichmentJson,
      });
      if (saveStatus === 0) {
        saved += 1;
      } else if (saveStatus === 2) {
        rejected += 1;
        console.error(
          `[enrich] item ${item.id} rejected by the saver and recorded as screened out`,
        );
      } else {
        failed += 1;
        console.error(`[enrich] item ${item.id} failed with exit status ${saveStatus}`);
      }
    }
  } finally {
    if (modelInvoked && !unloadedOnLast) {
      await unloadModel(baseUrl, model);
    }
  }

  console.log(
    `[enrich] saved ${saved}, rejected ${rejected}, failed ${failed} ${new Date().toISOString()}`,
  );
  if (failed > 0 || saved === 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(`[enrich] fatal: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
