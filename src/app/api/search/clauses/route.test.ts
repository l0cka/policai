/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const { searchPolicyClauses, checkPublicApiRequest } = vi.hoisted(() => ({
  searchPolicyClauses: vi.fn(),
  checkPublicApiRequest: vi.fn(),
}));

vi.mock('@/lib/chunks/search', () => ({
  searchPolicyClauses,
}));

vi.mock('@/lib/public-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/public-api')>()),
  checkPublicApiRequest,
}));

import { GET, OPTIONS, POST } from './route';

function clauseSearchUrl(query: string) {
  return new Request(`https://policai.org/api/search/clauses?${query}`);
}

describe('/api/search/clauses', () => {
  beforeEach(() => {
    searchPolicyClauses.mockReset();
    checkPublicApiRequest.mockReset();
    checkPublicApiRequest.mockResolvedValue(null);
    searchPolicyClauses.mockResolvedValue({
      mode: 'lexical',
      total: 1,
      results: [
        {
          chunkId: 'chunk-1',
          policyId: 'policy-1',
          policyTitle: 'Policy one',
          text: 'A verbatim clause.',
        },
      ],
    });
  });

  it('rejects a missing or whitespace-only query before searching', async () => {
    for (const query of ['', 'q=', 'q=%20%20', 'query=']) {
      const response = await GET(clauseSearchUrl(query));

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: 'Query parameter "q" is required.',
        success: false,
      });
    }
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('accepts the documented query alias and trims surrounding whitespace', async () => {
    const response = await GET(clauseSearchUrl('query=%20automated%20decision%20making%20'));

    expect(response.status).toBe(200);
    expect(searchPolicyClauses).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'automated decision making', limit: 12 }),
    );
  });

  it('rejects a query longer than 300 characters', async () => {
    const response = await GET(clauseSearchUrl(`q=${'a'.repeat(301)}`));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'Query must be 300 characters or fewer.',
      success: false,
    });
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('rejects unknown enum values and lists the allowed ones', async () => {
    const cases: Array<[string, string, string]> = [
      ['jurisdiction=nowhere', 'jurisdiction', 'federal, nsw, vic, qld, wa, sa, tas, act, nt'],
      [
        'type=manifesto',
        'type',
        'legislation, regulation, guideline, framework, standard, practice_note, policy, tool, funding_program',
      ],
      [
        'legalForce=moral',
        'legalForce',
        'binding, government_mandatory, expectation, voluntary, proposed',
      ],
      [
        'clauseKind=riddle',
        'clauseKind',
        'obligation, prohibition, definition, scope, exception, guidance, governance, procedural, background',
      ],
    ];

    for (const [query, name, allowed] of cases) {
      const response = await GET(clauseSearchUrl(`q=privacy&${query}`));

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: `Invalid ${name}. Allowed values: ${allowed}`,
        success: false,
      });
    }
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('passes supported filters through to the clause search', async () => {
    const response = await GET(
      clauseSearchUrl(
        'q=privacy&jurisdiction=federal&type=legislation&legalForce=binding&clauseKind=obligation&policyId=policy-9',
      ),
    );

    expect(response.status).toBe(200);
    expect(searchPolicyClauses).toHaveBeenCalledWith({
      q: 'privacy',
      jurisdiction: 'federal',
      policyType: 'legislation',
      legalForce: 'binding',
      clauseKind: 'obligation',
      policyId: 'policy-9',
      policyIds: undefined,
      limit: 12,
      offset: 0,
    });
  });

  it('rejects a policyId longer than 200 characters', async () => {
    const response = await GET(clauseSearchUrl(`q=privacy&policyId=${'p'.repeat(201)}`));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'policyId must be 200 characters or fewer.',
      success: false,
    });
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('trims, deduplicates and drops empties from policyIds', async () => {
    const response = await GET(
      clauseSearchUrl('q=privacy&policyIds=policy-1,%20policy-2,policy-1,,policy-3'),
    );

    expect(response.status).toBe(200);
    expect(searchPolicyClauses).toHaveBeenCalledWith(
      expect.objectContaining({ policyIds: ['policy-1', 'policy-2', 'policy-3'] }),
    );
  });

  it('treats an empty or separator-only policyIds list as unfiltered', async () => {
    for (const query of ['policyIds=', 'policyIds=%20,%20']) {
      const response = await GET(clauseSearchUrl(`q=privacy&${query}`));

      expect(response.status).toBe(200);
    }
    expect(searchPolicyClauses).toHaveBeenCalledWith(
      expect.objectContaining({ policyIds: undefined }),
    );
  });

  it('rejects more than 120 policyIds', async () => {
    const response = await GET(
      clauseSearchUrl(
        `q=privacy&policyIds=${Array.from({ length: 121 }, (_, index) => `policy-${index}`).join(',')}`,
      ),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'policyIds may list at most 120 policy IDs.',
      success: false,
    });
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('rejects a policyIds entry longer than 200 characters', async () => {
    const response = await GET(clauseSearchUrl(`q=privacy&policyIds=${'p'.repeat(201)}`));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'Each policyId must be 200 characters or fewer.',
      success: false,
    });
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('rejects a limit outside 1-30 or not an integer', async () => {
    for (const limit of ['0', '31', '-1', '2.5', 'many']) {
      const response = await GET(clauseSearchUrl(`q=privacy&limit=${limit}`));

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: 'Limit must be an integer from 1 to 30.',
        success: false,
      });
    }
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('passes an explicit limit through and defaults an empty one to 12', async () => {
    const response = await GET(clauseSearchUrl('q=privacy&limit=30'));
    const emptyResponse = await GET(clauseSearchUrl('q=privacy&limit='));

    expect(response.status).toBe(200);
    expect(emptyResponse.status).toBe(200);
    expect(searchPolicyClauses).toHaveBeenNthCalledWith(1, expect.objectContaining({ limit: 30 }));
    expect(searchPolicyClauses).toHaveBeenNthCalledWith(2, expect.objectContaining({ limit: 12 }));
  });

  it('rejects a negative or non-integer offset', async () => {
    for (const offset of ['-1', '2.5', 'abc']) {
      const response = await GET(clauseSearchUrl(`q=privacy&offset=${offset}`));

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: 'Offset must be an integer of 0 or more.',
        success: false,
      });
    }
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('passes an explicit offset through and defaults an empty one to 0', async () => {
    const response = await GET(clauseSearchUrl('q=privacy&offset=24'));
    const emptyResponse = await GET(clauseSearchUrl('q=privacy&offset='));

    expect(response.status).toBe(200);
    expect(emptyResponse.status).toBe(200);
    expect(searchPolicyClauses).toHaveBeenNthCalledWith(1, expect.objectContaining({ offset: 24 }));
    expect(searchPolicyClauses).toHaveBeenNthCalledWith(2, expect.objectContaining({ offset: 0 }));
  });

  it('returns the search outcome with public caching and CORS headers', async () => {
    const response = await GET(clauseSearchUrl('q=privacy'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeTruthy();
    expect(response.headers.get('Cache-Control')).toContain('s-maxage=300');
    expect(body).toEqual({
      success: true,
      mode: 'lexical',
      total: 1,
      data: [
        {
          chunkId: 'chunk-1',
          policyId: 'policy-1',
          policyTitle: 'Policy one',
          text: 'A verbatim clause.',
        },
      ],
    });
  });

  it('returns a no-store 500 when the clause search fails', async () => {
    searchPolicyClauses.mockRejectedValue(new Error('corpus unavailable'));

    const response = await GET(clauseSearchUrl('q=privacy'));

    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: 'Internal server error',
      success: false,
    });
  });

  it('returns the rate-limit response untouched without searching', async () => {
    const limited = NextResponse.json(
      { error: 'Too many requests', success: false },
      { status: 429 },
    );
    checkPublicApiRequest.mockResolvedValue(limited);

    const response = await GET(clauseSearchUrl('q=privacy'));

    expect(response).toBe(limited);
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('accepts POST JSON queries and responds with Cache-Control: private, no-store', async () => {
    searchPolicyClauses.mockResolvedValue({
      mode: 'hybrid',
      total: 1,
      results: [
        {
          chunkId: 'chunk-1',
          policyId: 'nsw-sc-gen-23',
          locator: 'Paragraph 10',
          excerpt: 'Generative AI must not be used to generate affidavits.',
          score: 0.9,
        },
      ],
    });

    const res = await POST(
      new Request('https://policai.org/api/search/clauses', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          q: 'affidavits generative oversight',
          policyIds: ['nsw-sc-gen-23'],
          limit: 8,
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(searchPolicyClauses).toHaveBeenCalledWith(
      expect.objectContaining({
        q: 'affidavits generative oversight',
        policyIds: ['nsw-sc-gen-23'],
        limit: 8,
      }),
    );
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.mode).toBe('hybrid');
    expect(body.data).toHaveLength(1);
  });

  it('rejects malformed or missing POST JSON query bodies with 400 and private, no-store', async () => {
    for (const body of ['{bad json', '[]', JSON.stringify({ q: '   ' })]) {
      const res = await POST(
        new Request('https://policai.org/api/search/clauses', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        }),
      );
      expect(res.status).toBe(400);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });

  it('answers preflight with CORS advertising GET and POST and no body', async () => {
    const response = OPTIONS();

    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('GET');
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(await response.text()).toBe('');
    expect(searchPolicyClauses).not.toHaveBeenCalled();
  });
});
