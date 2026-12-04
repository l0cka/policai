/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { searchPolicyClauses } = vi.hoisted(() => ({
  searchPolicyClauses: vi.fn(),
}));

vi.mock('@/lib/chunks/search', () => ({
  searchPolicyClauses,
}));

import { OPTIONS, POST } from './route';

describe('POST /api/search/clauses', () => {
  beforeEach(() => {
    searchPolicyClauses.mockReset();
  });

  it('accepts JSON queries and responds with Cache-Control: private, no-store', async () => {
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

  it('rejects malformed or missing JSON query bodies with 400 and private, no-store', async () => {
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

  it('advertises POST in OPTIONS Allow-Methods', () => {
    const res = OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
  });
});
