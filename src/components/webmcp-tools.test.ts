/* @vitest-environment node */

import { describe, expect, it, vi } from 'vitest';
import {
  registerPolicaiWebMcpTools,
  type WebMcpModelContext,
} from './webmcp-tool-registry';

describe('Policai WebMCP tools', () => {
  it('registers and executes the read-only public tools', async () => {
    const registered: Parameters<WebMcpModelContext['registerTool']>[0][] = [];
    const registerTool = vi.fn(async (tool) => {
      registered.push(tool);
    });
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith('/api/search/clauses')) {
        return Response.json({
          success: true,
          mode: 'lexical',
          total: 1,
          data: [
            {
              chunkId: 'policy-a:0001:abcdef12',
              policyId: 'policy-a',
              policyTitle: 'Policy A',
              jurisdiction: 'federal',
              policyType: 'framework',
              legalForce: 'guidance',
              locator: 'Section 1',
              anchorSlug: 'section-1',
              headingPath: ['Section 1'],
              clauseKind: 'obligation',
              reproductionTier: 'verbatim_full',
              licenceLabel: 'CC BY 4.0',
              excerpt: 'Agencies must publish an AI transparency statement.',
              text: 'Agencies must publish an AI transparency statement.',
              citation: 'Agency, Policy A (2026) Section 1',
              sourceUrl: 'https://example.gov.au/policy-a',
              sourceContentHash: 'a'.repeat(64),
              chunkHash: 'b'.repeat(64),
              score: 12,
            },
          ],
        });
      }
      if (String(input).startsWith('/api/court-requirements')) {
        return Response.json({
          data: [
            {
              id: 'requirement-a',
              policyId: 'policy-a',
              actor: 'Judicial officers',
              modality: 'must_not',
              action: 'Use generative AI to formulate reasons.',
              conditions: [],
              exceptions: [],
              topics: ['reasons'],
              source: {
                url: 'https://example.gov.au/policy-a',
                contentHash: 'a'.repeat(64),
                locator: 'paragraph 4',
                quote: 'Judicial officers must not use generative AI.',
              },
              extraction: {
                method: 'manual',
                extractedAt: '2026-01-01T00:00:00Z',
                extractedBy: 'Editor',
              },
              verification: {
                status: 'verified',
                reviewedAt: '2026-01-02T00:00:00Z',
                reviewedBy: 'Reviewer',
              },
              policy: {
                id: 'policy-a',
                title: 'Policy A',
                jurisdiction: 'federal',
                agencies: ['Agency'],
                status: 'active',
              },
            },
          ],
          total: 1,
          success: true,
        });
      }
      return Response.json({
          data: [
            {
              id: 'policy-a',
              title: 'Policy A',
              description: 'Description',
              jurisdiction: 'federal',
              type: 'framework',
              status: 'active',
              effectiveDate: '2026-01-01',
              agencies: ['Agency'],
              sourceUrl: 'https://example.gov.au/policy-a',
            },
          ],
          success: true,
        });
    }) as unknown as typeof fetch;
    const controller = new AbortController();

    await registerPolicaiWebMcpTools(
      { registerTool },
      fetchImpl,
      controller.signal,
    );

    expect(registered.map((tool) => tool.name)).toEqual([
      'search_policies',
      'get_policy',
      'search_court_requirements',
      'list_developments',
      'find_rules',
      'search_clauses',
    ]);
    expect(
      registered.every(
        (tool) =>
          tool.annotations.readOnlyHint && tool.annotations.untrustedContentHint,
      ),
    ).toBe(true);
    expect(registerTool).toHaveBeenCalledWith(
      expect.any(Object),
      { signal: controller.signal },
    );

    const result = await registered[0].execute(
      { search: 'assurance', jurisdiction: 'federal' },
      { signal: controller.signal },
    );

    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/policies?search=assurance&jurisdiction=federal',
      { headers: { Accept: 'application/json' }, signal: controller.signal },
    );
    expect(result).toEqual({
      total: 1,
      available: 1,
      policies: [
        {
          id: 'policy-a',
          title: 'Policy A',
          description: 'Description',
          jurisdiction: 'federal',
          type: 'framework',
          status: 'active',
          effectiveDate: '2026-01-01',
          agencies: ['Agency'],
          sourceUrl: 'https://example.gov.au/policy-a',
          lastReviewedAt: undefined,
        },
      ],
    });

    const requirementResult = await registered[2].execute(
      { jurisdiction: 'nsw', actor: 'judge', modality: 'should_not', limit: 10 },
      { signal: controller.signal },
    );
    expect(fetchImpl).toHaveBeenLastCalledWith(
      '/api/court-requirements?jurisdiction=nsw&actor=judge&modality=should_not&limit=10',
      { headers: { Accept: 'application/json' }, signal: controller.signal },
    );
    expect(requirementResult).toMatchObject({
      total: 1,
      offset: 0,
      count: 1,
      requirements: [{ id: 'requirement-a', modality: 'must_not' }],
    });

    const clauseResult = await registered[5].execute(
      { query: 'transparency statement', jurisdiction: 'federal', clauseKind: 'obligation', limit: 5 },
      { signal: controller.signal },
    );
    expect(fetchImpl).toHaveBeenLastCalledWith(
      '/api/search/clauses?q=transparency+statement&jurisdiction=federal&clauseKind=obligation&limit=5',
      { headers: { Accept: 'application/json' }, signal: controller.signal },
    );
    expect(clauseResult).toMatchObject({
      total: 1,
      offset: 0,
      count: 1,
      clauses: [{ chunkId: 'policy-a:0001:abcdef12', locator: 'Section 1' }],
    });

    await expect(
      registered[0].execute({ jurisdiction: 'overseas' }),
    ).rejects.toThrow('jurisdiction must be one of');
  });

  it('forwards offset pagination and echoes the page metadata', async () => {
    const registered: Parameters<WebMcpModelContext['registerTool']>[0][] = [];
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      if (String(input).startsWith('/api/developments')) {
        return Response.json({
          data: [{ id: 'dev-a', title: 'Development A' }],
          total: 42,
          success: true,
        });
      }
      return Response.json({ data: [], total: 42, success: true });
    }) as unknown as typeof fetch;

    await registerPolicaiWebMcpTools(
      {
        registerTool: async (tool) => {
          registered.push(tool);
        },
      },
      fetchImpl,
    );

    const requirementPage = await registered[2].execute({
      jurisdiction: 'nsw',
      limit: 10,
      offset: 10,
    });
    expect(urls[urls.length - 1]).toBe(
      '/api/court-requirements?jurisdiction=nsw&limit=10&offset=10',
    );
    expect(requirementPage).toEqual({
      total: 42,
      offset: 10,
      count: 0,
      requirements: [],
    });

    const developmentPage = await registered[3].execute({ offset: 20 });
    expect(urls[urls.length - 1]).toBe('/api/developments?limit=20&offset=20');
    expect(developmentPage).toEqual({
      total: 42,
      offset: 20,
      count: 1,
      developments: [{ id: 'dev-a', title: 'Development A' }],
    });

    const clausePage = await registered[5].execute({
      query: 'transparency statement',
      offset: 6,
    });
    expect(urls[urls.length - 1]).toBe(
      '/api/search/clauses?q=transparency+statement&limit=10&offset=6',
    );
    expect(clausePage).toEqual({
      total: 42,
      offset: 6,
      count: 0,
      clauses: [],
    });

    await expect(
      registered[5].execute({ query: 'transparency statement', offset: -1 }),
    ).rejects.toThrow('offset must be an integer of 0 or more');
    await expect(
      registered[2].execute({ offset: 1.5 }),
    ).rejects.toThrow('offset must be an integer of 0 or more');
  });
});
