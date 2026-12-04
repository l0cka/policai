import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditCatalogPolicy } from './catalog';
import {
  CORPUS_R2_KEY_PREFIX,
  SEMANTIC_EMBEDDING_MODEL,
  queryPrivateSemanticClauses,
  resolveCloudflareSemanticEnv,
  type PrivateSemanticEnv,
} from './private-semantic-search';
import { reviewDocument } from './review-engine';

function createMockEnv(options: {
  vectorsByCall?: number[][];
  matchesByCall?: Array<
    Array<{
      id: string;
      score: number;
      metadata?: Record<string, string | number | boolean>;
    }>
  >;
  bundlesByPolicyId?: Record<string, unknown>;
  aiDelayMs?: number;
}): {
  env: PrivateSemanticEnv;
  aiRun: ReturnType<typeof vi.fn>;
  vectorQuery: ReturnType<typeof vi.fn>;
  r2Get: ReturnType<typeof vi.fn>;
} {
  let vectorCallIdx = 0;

  const aiRun = vi.fn(async (_model: string, inputs: { text: string[] }) => {
    if (options.aiDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, options.aiDelayMs));
    }
    if (options.vectorsByCall) {
      return { data: options.vectorsByCall };
    }
    return {
      data: inputs.text.map((_, idx) => [idx + 0.1, 0.2, 0.3]),
    };
  });

  const vectorQuery = vi.fn(async () => {
    const matches = options.matchesByCall?.[vectorCallIdx] ?? [];
    vectorCallIdx += 1;
    return { matches };
  });

  const r2Get = vi.fn(async (key: string) => {
    if (!key.startsWith(CORPUS_R2_KEY_PREFIX) || !key.endsWith('.json')) {
      return null;
    }
    const policyId = key.slice(CORPUS_R2_KEY_PREFIX.length, -'.json'.length);
    const bundle = options.bundlesByPolicyId?.[policyId];
    if (!bundle) return null;
    const serialized = JSON.stringify(bundle);
    return {
      text: async () => serialized,
    };
  });

  return {
    env: {
      AI: { run: aiRun },
      VECTORIZE_CHUNKS: { query: vectorQuery },
      CORPUS_R2: { get: r2Get },
    },
    aiRun,
    vectorQuery,
    r2Get,
  };
}

describe('private-semantic-search', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retrieves and deduplicates in-account clauses strictly within allowedPolicyIds with zero fetch calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const { env, aiRun, vectorQuery, r2Get } = createMockEnv({
      matchesByCall: [
        [
          {
            id: 'vec-1',
            score: 0.81234,
            metadata: {
              chunkId: 'nsw-sc-gen-23::para-10',
              policyId: 'nsw-sc-gen-23',
              jurisdiction: 'nsw',
              clauseKind: 'prohibition',
            },
          },
          {
            id: 'vec-unscoped',
            score: 0.99,
            metadata: {
              chunkId: 'other-policy::sec-1',
              policyId: 'other-policy',
              jurisdiction: 'vic',
            },
          },
        ],
        [
          {
            id: 'vec-1-higher',
            score: 0.91456,
            metadata: {
              chunkId: 'nsw-sc-gen-23::para-10',
              policyId: 'nsw-sc-gen-23',
            },
          },
          {
            id: 'vec-2',
            score: 0.77,
            metadata: {
              chunkId: 'au-privacy-app-1::app-1-7',
              policyId: 'au-privacy-app-1',
            },
          },
        ],
      ],
      bundlesByPolicyId: {
        'nsw-sc-gen-23': {
          policyId: 'nsw-sc-gen-23',
          policyTitle: 'Supreme Court of NSW Practice Note SC Gen 23',
          jurisdiction: 'nsw',
          policyType: 'practice_note',
          legalForce: 'mandatory',
          sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
          sourceContentHash: 'a'.repeat(64),
          chunks: [
            {
              id: 'nsw-sc-gen-23::para-10',
              policyId: 'nsw-sc-gen-23',
              locator: 'Para 10',
              anchorSlug: 'para-10',
              headingPath: ['Use of Gen AI', 'Affidavits'],
              clauseKind: 'prohibition',
              reproductionTier: 'verbatim_full',
              excerpt: 'Generative AI must not be used to generate affidavits.',
              text: 'Generative AI must not be used to generate the content of affidavits or witness statements.',
              sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23#para-10',
              sourceContentHash: 'a'.repeat(64),
              chunkHash: 'b'.repeat(64),
            },
          ],
        },
        'au-privacy-app-1': {
          policyId: 'au-privacy-app-1',
          policyTitle: 'Australian Privacy Principles — APP 1.7',
          jurisdiction: 'federal',
          policyType: 'legislation',
          legalForce: 'mandatory',
          sourceUrl: 'https://oaic.gov.au/app-1',
          sourceContentHash: 'c'.repeat(64),
          chunks: [
            {
              id: 'au-privacy-app-1::app-1-7',
              policyId: 'au-privacy-app-1',
              locator: 'APP 1.7',
              anchorSlug: 'app-1-7',
              headingPath: ['Automated decisions'],
              clauseKind: 'obligation',
              reproductionTier: 'pinpoint_excerpt',
              excerpt: 'Privacy policies must disclose automated decisions affecting individuals.',
              text: 'Should be omitted when reproductionTier is pinpoint_excerpt.',
              sourceUrl: 'https://oaic.gov.au/app-1#1-7',
              sourceContentHash: 'c'.repeat(64),
              chunkHash: 'd'.repeat(64),
            },
          ],
        },
        'other-policy': {
          policyId: 'other-policy',
          policyTitle: 'Out of scope policy',
          chunks: [
            {
              id: 'other-policy::sec-1',
              policyId: 'other-policy',
              locator: 'Sec 1',
              excerpt: 'Must never be returned.',
            },
          ],
        },
      },
    });

    const results = await queryPrivateSemanticClauses({
      queries: [
        'Staff may freely generate affidavits using generative AI tools.',
        'Disclose automated decisions in the public privacy policy.',
      ],
      allowedPolicyIds: ['nsw-sc-gen-23', 'au-privacy-app-1'],
      env,
      timeoutMs: 2000,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(aiRun).toHaveBeenCalledTimes(1);
    expect(aiRun).toHaveBeenCalledWith(SEMANTIC_EMBEDDING_MODEL, {
      text: [
        'Staff may freely generate affidavits using generative AI tools.',
        'Disclose automated decisions in the public privacy policy.',
      ],
    });
    expect(vectorQuery).toHaveBeenCalledTimes(2);
    expect(r2Get).toHaveBeenCalledTimes(2);
    expect(r2Get).toHaveBeenCalledWith('chunks/v1/nsw-sc-gen-23.json');
    expect(r2Get).toHaveBeenCalledWith('chunks/v1/au-privacy-app-1.json');
    expect(r2Get).not.toHaveBeenCalledWith('chunks/v1/other-policy.json');

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      chunkId: 'nsw-sc-gen-23::para-10',
      policyId: 'nsw-sc-gen-23',
      policyTitle: 'Supreme Court of NSW Practice Note SC Gen 23',
      locator: 'Para 10',
      clauseKind: 'prohibition',
      score: 0.9146,
      text: 'Generative AI must not be used to generate the content of affidavits or witness statements.',
    });
    expect(results[1]).toMatchObject({
      chunkId: 'au-privacy-app-1::app-1-7',
      policyId: 'au-privacy-app-1',
      locator: 'APP 1.7',
      score: 0.77,
    });
    expect(results[1].text).toBeUndefined();

    const policiesById = new Map<string, AuditCatalogPolicy>([
      [
        'nsw-sc-gen-23',
        {
          id: 'nsw-sc-gen-23',
          title: 'Supreme Court of NSW Practice Note SC Gen 23',
          jurisdiction: 'nsw',
          type: 'practice_note',
          status: 'active',
          themes: ['courts'],
          sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
          revisionHash: 'r'.repeat(64),
          sourceContentHash: 'a'.repeat(64),
        },
      ],
    ]);

    const review = reviewDocument({
      paragraphs: [
        {
          paragraphNumber: 1,
          text: 'Lawyers may freely generate affidavits using public generative AI tools.',
          startOffset: 0,
          endOffset: 71,
        },
      ],
      obligations: [],
      policiesById,
      clauseHits: results,
    });
    expect(review.searchMode).toBe('hybrid');
    expect(review.findings.some((f) => f.sourceKind === 'semantic_clause')).toBe(true);
  });

  it('passes policyId filter to Vectorize when exactly one policy is allowed', async () => {
    const { env, vectorQuery } = createMockEnv({
      matchesByCall: [[]],
      bundlesByPolicyId: {},
    });

    await queryPrivateSemanticClauses({
      queries: ['Human oversight for court filings'],
      allowedPolicyIds: ['nsw-sc-gen-23'],
      env,
    });

    expect(vectorQuery).toHaveBeenCalledWith(
      [0.1, 0.2, 0.3],
      expect.objectContaining({
        filter: { policyId: 'nsw-sc-gen-23' },
        returnMetadata: 'all',
      }),
    );
  });

  it('degrades gracefully on timeout without throwing or calling fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { env } = createMockEnv({
      aiDelayMs: 250,
    });

    const started = Date.now();
    const results = await queryPrivateSemanticClauses({
      queries: ['Mandatory human oversight'],
      allowedPolicyIds: ['nsw-sc-gen-23'],
      env,
      timeoutMs: 25,
    });
    const elapsed = Date.now() - started;

    expect(results).toEqual([]);
    expect(elapsed).toBeLessThan(200);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back cleanly when Cloudflare bindings are missing or outside Workers', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const resolved = await resolveCloudflareSemanticEnv();
    expect(resolved).toBeNull();

    const fromNull = await queryPrivateSemanticClauses({
      queries: ['AI governance requirements'],
      allowedPolicyIds: ['nsw-sc-gen-23'],
      env: null,
    });
    expect(fromNull).toEqual([]);

    const fromPartial = await queryPrivateSemanticClauses({
      queries: ['AI governance requirements'],
      allowedPolicyIds: ['nsw-sc-gen-23'],
      env: { AI: { run: vi.fn() } },
    });
    expect(fromPartial).toEqual([]);

    const fromEmptyScope = await queryPrivateSemanticClauses({
      queries: ['AI governance requirements'],
      allowedPolicyIds: [],
      env: createMockEnv({}).env,
    });
    expect(fromEmptyScope).toEqual([]);

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
