import { createHash } from 'node:crypto';
import { getPublicPolicyChunkBundle, getChunkReuseOverrides } from '@/lib/chunks/store';
import type { PolicyChunk } from '@/lib/chunks/types';
import { cliRun, parseCli } from '@/lib/cli-args';
import { dataFile } from '@/lib/data-files';
import { getObligations, getPolicies, getRuleScopes, getSiteReuse } from '@/lib/data-service';
import { readJsonFile, writeJsonFile } from '@/lib/file-store';
import {
  OBLIGATION_DOMAINS,
  OBLIGATION_MODALITIES,
  type InstrumentObligation,
  type ObligationDomain,
  type ObligationModality,
} from '@/lib/obligations';
import type { Policy } from '@/types';

const FLAGS = {
  policy: { type: 'string', value: '<policy-id>', help: 'single policyId to stage obligations for' },
  limit: { type: 'string', value: '<n>', help: 'max number of non-court instruments to process (default 15)' },
  model: { type: 'string', value: '<model>', help: 'local loopback Ollama model (default inkling-2-mini:latest)' },
  'dry-run': { type: 'boolean', help: 'print staged candidates without writing data/obligations.json' },
} as const;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const PRIORITY_POLICY_KEYWORDS = [
  'privacy-act',
  'oaic',
  'dta',
  'voluntary-ai-safety',
  'national-framework-for-the-assurance',
  'nsw-ai-assessment',
  'apra',
  'asic',
  'tga',
  'esafety',
  'digital-id',
  'qld',
  'vic',
  'wa',
];

function inferDomain(policy: Policy): ObligationDomain {
  const haystack = `${policy.id} ${policy.title} ${policy.themes.join(' ')}`.toLowerCase();
  if (policy.type === 'practice_note') return 'court';
  if (haystack.includes('privacy') || haystack.includes('oaic')) return 'privacy';
  if (haystack.includes('safety') || haystack.includes('guardrail') || haystack.includes('esafety')) return 'safety';
  if (
    haystack.includes('government') ||
    haystack.includes('dta') ||
    haystack.includes('public sector') ||
    haystack.includes('assurance')
  ) {
    return 'government';
  }
  return 'sector';
}

function assertLoopbackOllama(baseUrl: string): URL {
  const parsed = new URL(baseUrl);
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Refusing non-loopback Ollama host: ${parsed.hostname}`);
  }
  return parsed;
}

interface RawStagedCandidate {
  actor?: unknown;
  modality?: unknown;
  action?: unknown;
  conditions?: unknown;
  exceptions?: unknown;
  topics?: unknown;
  quote?: unknown;
  domain?: unknown;
}

async function callOllamaExtract(input: {
  baseUrl: string;
  model: string;
  policy: Policy;
  chunk: PolicyChunk;
  think: boolean;
}): Promise<string> {
  const url = assertLoopbackOllama(input.baseUrl);
  const endpoint = new URL('/api/chat', url);
  const sourceText = input.chunk.text ?? input.chunk.excerpt;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: input.model,
      stream: false,
      think: input.think,
      format: 'json',
      options: {
        temperature: 0,
        num_predict: input.think ? 4096 : 1024,
      },
      messages: [
        {
          role: 'system',
          content:
            'Extract concrete compliance obligations or prohibitions from Australian AI policy text. Output strictly valid JSON: {"obligations":[{"actor":"...","modality":"must|must_not|should|should_not|may|prohibited","action":"...","conditions":[],"exceptions":[],"topics":[],"quote":"exact substring from source text"}]}. Never invent text. If none exist, return {"obligations":[]}.',
        },
        {
          role: 'user',
          content: `Instrument: ${input.policy.title}\nLocator: ${input.chunk.locator}\nText:\n${sourceText}`,
        },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`Ollama chat failed (${response.status})`);
  }
  const payload = (await response.json()) as {
    message?: { content?: string };
  };
  return (payload.message?.content ?? '').trim();
}

function parseCandidates(
  rawJson: string,
  policy: Policy,
  chunk: PolicyChunk,
  model: string,
): InstrumentObligation[] {
  let parsed: { obligations?: RawStagedCandidate[] };
  try {
    parsed = JSON.parse(rawJson) as { obligations?: RawStagedCandidate[] };
  } catch {
    return [];
  }
  if (!Array.isArray(parsed.obligations)) return [];

  const sourceText = (chunk.text ?? chunk.excerpt).toLowerCase();
  const sourceUrl = policy.verification?.source?.url || policy.sourceUrl;
  const contentHash = policy.verification?.source?.contentHash;
  if (!sourceUrl || !contentHash) return [];

  const now = new Date().toISOString();
  const staged: InstrumentObligation[] = [];

  for (const item of parsed.obligations) {
    const actor = typeof item.actor === 'string' ? item.actor.trim() : '';
    const modality = typeof item.modality === 'string' ? item.modality.trim() : '';
    const action = typeof item.action === 'string' ? item.action.trim() : '';
    const quote = typeof item.quote === 'string' ? item.quote.trim() : '';
    if (!actor || !action || !quote) continue;
    if (!(OBLIGATION_MODALITIES as readonly string[]).includes(modality)) continue;
    if (!sourceText.includes(quote.toLowerCase())) continue;

    const domainCandidate = typeof item.domain === 'string' ? item.domain.trim() : '';
    const domain: ObligationDomain = (OBLIGATION_DOMAINS as readonly string[]).includes(domainCandidate)
      ? (domainCandidate as ObligationDomain)
      : inferDomain(policy);

    const conditions = Array.isArray(item.conditions)
      ? item.conditions.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0).map((entry) => entry.trim())
      : [];
    const exceptions = Array.isArray(item.exceptions)
      ? item.exceptions.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0).map((entry) => entry.trim())
      : [];
    const topics = Array.isArray(item.topics)
      ? item.topics.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0).map((entry) => entry.trim())
      : [...policy.themes];

    const digest = createHash('sha256')
      .update(`${policy.id}|${chunk.locator}|${actor}|${modality}|${action}`)
      .digest('hex')
      .slice(0, 10);

    staged.push({
      id: `${policy.id}:chunk:${digest}`,
      policyId: policy.id,
      domain,
      actor,
      modality: modality as ObligationModality,
      action,
      conditions,
      exceptions,
      topics: topics.length > 0 ? topics : [...policy.themes],
      source: {
        url: sourceUrl,
        contentHash,
        locator: chunk.locator,
        quote: quote.slice(0, 400),
      },
      extraction: {
        method: 'ai',
        extractedAt: now,
        extractedBy: `stage-obligations-from-chunks:${model}`,
      },
      verification: {
        status: 'pending_review',
      },
    });
  }

  return staged;
}

function selectTargetPolicies(policies: readonly Policy[], singleId?: string, limit = 15): Policy[] {
  const verifiedNonCourt = policies.filter(
    (policy) => policy.type !== 'practice_note' && Boolean(policy.verification?.source?.contentHash),
  );
  if (singleId) {
    return verifiedNonCourt.filter((policy) => policy.id === singleId);
  }
  const scored = verifiedNonCourt
    .map((policy) => {
      const idx = PRIORITY_POLICY_KEYWORDS.findIndex((kw) => policy.id.toLowerCase().includes(kw));
      const rank = idx === -1 ? 999 : idx;
      return { policy, rank };
    })
    .sort((a, b) => a.rank - b.rank || a.policy.id.localeCompare(b.policy.id));

  return scored.slice(0, limit).map((item) => item.policy);
}

async function main() {
  const { values } = cliRun(parseCli('npm run stage:obligations --', FLAGS, process.argv.slice(2)));
  const model = values.model ?? process.env.OLLAMA_OBLIGATION_MODEL ?? 'inkling-2-mini:latest';
  const baseUrl = process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434';
  const dryRun = Boolean(values['dry-run']);
  const limit = values.limit ? Number(values.limit) : 15;
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error('--limit must be a positive integer');
  }

  const [policies, ruleScopes, siteReuse, overrides, existing] = await Promise.all([
    getPolicies(),
    getRuleScopes(),
    getSiteReuse(),
    getChunkReuseOverrides(),
    getObligations(),
  ]);

  const targets = selectTargetPolicies(policies, values.policy, limit);
  const scopeByPolicy = new Map(ruleScopes.map((scope) => [scope.policyId, scope]));
  const existingKeys = new Set(
    existing.map(
      (item) => `${item.policyId}::${item.source.locator.toLowerCase()}::${item.action.toLowerCase()}`,
    ),
  );

  const newlyStaged: InstrumentObligation[] = [];
  let inspectedChunks = 0;

  for (const policy of targets) {
    const bundle = await getPublicPolicyChunkBundle({
      policy,
      courtRequirements: [],
      ruleScope: scopeByPolicy.get(policy.id),
      siteReuse,
      overrides,
    });
    const normativeChunks = bundle.chunks.filter(
      (chunk) =>
        chunk.clauseKind === 'obligation' ||
        chunk.clauseKind === 'prohibition' ||
        chunk.clauseKind === 'governance',
    );
    for (const chunk of normativeChunks) {
      inspectedChunks += 1;
      if (dryRun) continue;
      let raw = await callOllamaExtract({
        baseUrl,
        model,
        policy,
        chunk,
        think: true,
      });
      if (!raw) {
        raw = await callOllamaExtract({
          baseUrl,
          model,
          policy,
          chunk,
          think: false,
        });
      }
      const candidates = parseCandidates(raw, policy, chunk, model);
      for (const candidate of candidates) {
        const key = `${candidate.policyId}::${candidate.source.locator.toLowerCase()}::${candidate.action.toLowerCase()}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        newlyStaged.push(candidate);
      }
    }
  }

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          model,
          targetPolicies: targets.map((policy) => policy.id),
          normativeChunksQueued: inspectedChunks,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (newlyStaged.length > 0) {
    const current = await readJsonFile<InstrumentObligation[]>(dataFile('obligations'), []);
    await writeJsonFile(dataFile('obligations'), [...current, ...newlyStaged]);
  }

  console.log(
    JSON.stringify(
      {
        dryRun: false,
        model,
        policiesProcessed: targets.length,
        inspectedChunks,
        stagedPendingReview: newlyStaged.length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
