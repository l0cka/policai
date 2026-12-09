import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { RATE_LIMITS, type RateLimitConfig } from "@/lib/rate-limit";

const mockCheckRateLimit = vi.fn<
  (request: Request, config: RateLimitConfig) => Promise<NextResponse | null>
>(async () => null);

vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  checkRateLimit: (request: Request, config: RateLimitConfig) =>
    mockCheckRateLimit(request, config),
}));

function postRpc(payload: unknown, rawBody?: string) {
  return new Request("https://policai.org/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: rawBody ?? JSON.stringify(payload),
  });
}

describe("Public Stateless Streamable HTTP MCP (/mcp)", () => {
  beforeEach(() => {
    mockCheckRateLimit.mockResolvedValue(null);
  });

  it("handles initialize, notifications/initialized, and ping with CORS headers", async () => {
    const { POST } = await import("./route");

    const initRes = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    );
    expect(initRes.status).toBe(200);
    expect(initRes.headers.get("Access-Control-Allow-Origin")).toBeTruthy();
    expect(initRes.headers.get("Access-Control-Allow-Methods")).toContain(
      "POST",
    );
    const initBody = (await initRes.json()) as {
      jsonrpc: string;
      id: number;
      result: {
        protocolVersion: string;
        serverInfo: { name: string; version: string };
        capabilities: { tools: Record<string, unknown> };
        instructions: string;
      };
    };
    expect(initBody.jsonrpc).toBe("2.0");
    expect(initBody.id).toBe(1);
    expect(initBody.result.protocolVersion).toBe("2025-06-18");
    expect(initBody.result.serverInfo).toEqual({
      name: "policai",
      version: "1.0.0",
    });
    expect(initBody.result.instructions).toContain("not provide legal advice");

    const notifRes = await POST(
      postRpc({ jsonrpc: "2.0", method: "notifications/initialized" }),
    );
    expect(notifRes.status).toBe(202);
    expect(notifRes.headers.get("Access-Control-Allow-Origin")).toBeTruthy();

    const pingRes = await POST(
      postRpc({ jsonrpc: "2.0", id: "p-1", method: "ping" }),
    );
    expect(pingRes.status).toBe(200);
    expect(await pingRes.json()).toEqual({
      jsonrpc: "2.0",
      id: "p-1",
      result: {},
    });
  });

  it("lists all 12 read-only public tools and exposes zero editorial write tools", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      postRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      result: {
        tools: Array<{
          name: string;
          annotations: { readOnlyHint: boolean; destructiveHint: boolean };
        }>;
      };
    };

    const names = body.result.tools.map((tool) => tool.name);
    expect(names).toEqual([
      "search_policies",
      "get_policy",
      "search_court_requirements",
      "search_developments",
      "list_timeline",
      "list_agencies",
      "get_status",
      "list_obligations",
      "find_rules",
      "search_clauses",
      "get_policy_chunks",
      "list_analysis",
    ]);

    for (const tool of body.result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
    }

    for (const forbidden of [
      "stage_source_url",
      "record_decision",
      "verify_register_record",
      "review_court_requirement",
      "list_themes",
    ]) {
      expect(names).not.toContain(forbidden);
    }
  });

  it("executes list_obligations, find_rules, search_clauses, get_policy_chunks, and list_analysis with provenance", async () => {
    const { POST } = await import("./route");

    const obligationsRes = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "list_obligations",
          arguments: { domain: "privacy", limit: 5 },
        },
      }),
    );
    const obligationsBody = (await obligationsRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          notice: string;
          total: number;
          obligations: Array<{
            id: string;
            sourceUrl: string;
            policaiUrl: string;
            source: { contentHash: string; quote: string; locator: string };
          }>;
        };
      };
    };
    expect(obligationsBody.result.isError).toBeFalsy();
    expect(obligationsBody.result.structuredContent.notice).toContain(
      "not provide legal advice",
    );
    expect(obligationsBody.result.structuredContent.total).toBeGreaterThan(0);
    const firstOb = obligationsBody.result.structuredContent.obligations[0];
    expect(firstOb.sourceUrl).toMatch(/^https:\/\//);
    expect(firstOb.policaiUrl).toMatch(/^https:\/\/policai\.org\/policies\//);
    expect(firstOb.source.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(firstOb.source.quote.length).toBeGreaterThan(0);
    expect(firstOb.source.locator.length).toBeGreaterThan(0);

    const rulesRes = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "find_rules",
          arguments: {
            audiences: ["privacy_act_entity"],
            jurisdictions: ["nsw"],
          },
        },
      }),
    );
    const rulesBody = (await rulesRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          notice: string;
          total: number;
          groups: Array<{
            force: string;
            rules: Array<{ sourceUrl: string; policaiUrl: string }>;
          }>;
        };
      };
    };
    expect(rulesBody.result.isError).toBeFalsy();
    expect(rulesBody.result.structuredContent.total).toBeGreaterThan(0);
    const firstRule = rulesBody.result.structuredContent.groups[0]?.rules[0];
    expect(firstRule?.sourceUrl).toMatch(/^https:\/\//);
    expect(firstRule?.policaiUrl).toMatch(/^https:\/\/policai\.org\/policies\//);

    const clausesRes = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "search_clauses",
          arguments: { q: "automated decision", limit: 3 },
        },
      }),
    );
    const clausesBody = (await clausesRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          notice: string;
          results: Array<{
            policyId: string;
            sourceUrl: string;
            policaiUrl: string;
          }>;
        };
      };
    };
    expect(clausesBody.result.isError).toBeFalsy();
    expect(clausesBody.result.structuredContent.results.length).toBeGreaterThan(
      0,
    );
    const firstHit = clausesBody.result.structuredContent.results[0];
    expect(firstHit.sourceUrl).toMatch(/^https:\/\//);
    expect(firstHit.policaiUrl).toBe(
      `https://policai.org/policies/${encodeURIComponent(firstHit.policyId)}`,
    );

    const chunksRes = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "get_policy_chunks",
          arguments: { policyId: firstHit.policyId, limit: 3 },
        },
      }),
    );
    const chunksBody = (await chunksRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          notice: string;
          policyId: string;
          sourceUrl: string;
          policaiUrl: string;
          chunks: unknown[];
        };
      };
    };
    expect(chunksBody.result.isError).toBeFalsy();
    expect(chunksBody.result.structuredContent.policyId).toBe(firstHit.policyId);
    expect(chunksBody.result.structuredContent.sourceUrl).toMatch(/^https:\/\//);
    expect(chunksBody.result.structuredContent.policaiUrl).toBe(
      `https://policai.org/policies/${encodeURIComponent(firstHit.policyId)}`,
    );

    const analysisRes = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: {
          name: "list_analysis",
          arguments: { limit: 5 },
        },
      }),
    );
    const analysisBody = (await analysisRes.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          notice: string;
          articles: Array<{
            slug: string;
            policaiUrl: string;
            sourceUrl: string;
          }>;
        };
      };
    };
    expect(analysisBody.result.isError).toBeFalsy();
    expect(analysisBody.result.structuredContent.notice).toContain(
      "not provide legal advice",
    );
    if (analysisBody.result.structuredContent.articles.length > 0) {
      expect(
        analysisBody.result.structuredContent.articles[0].policaiUrl,
      ).toMatch(/^https:\/\/policai\.org\/analysis\//);
    }
  });

  it("pages list_obligations with offset and rejects negative offsets", async () => {
    const { POST } = await import("./route");

    async function callListObligations(id: number, args: Record<string, unknown>) {
      const res = await POST(
        postRpc({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "list_obligations", arguments: args },
        }),
      );
      return (await res.json()) as {
        result: {
          isError?: boolean;
          structuredContent: {
            total: number;
            offset: number;
            count: number;
            obligations: Array<{ id: string }>;
          };
        };
      };
    }

    const full = await callListObligations(40, { limit: 200 });
    expect(full.result.isError).toBeFalsy();
    expect(full.result.structuredContent.total).toBeGreaterThan(10);
    expect(full.result.structuredContent.count).toBe(
      full.result.structuredContent.total,
    );

    const firstPage = await callListObligations(41, { limit: 5 });
    const secondPage = await callListObligations(42, { limit: 5, offset: 5 });
    expect(firstPage.result.isError).toBeFalsy();
    expect(secondPage.result.isError).toBeFalsy();
    expect(
      firstPage.result.structuredContent.obligations.map((item) => item.id),
    ).toEqual(
      full.result.structuredContent.obligations.slice(0, 5).map((item) => item.id),
    );
    expect(
      secondPage.result.structuredContent.obligations.map((item) => item.id),
    ).toEqual(
      full.result.structuredContent.obligations.slice(5, 10).map((item) => item.id),
    );
    expect(secondPage.result.structuredContent.offset).toBe(5);
    expect(secondPage.result.structuredContent.total).toBe(
      full.result.structuredContent.total,
    );

    const beyondEnd = await callListObligations(43, {
      limit: 5,
      offset: full.result.structuredContent.total + 10,
    });
    expect(beyondEnd.result.isError).toBeFalsy();
    expect(beyondEnd.result.structuredContent.count).toBe(0);
    expect(beyondEnd.result.structuredContent.obligations).toEqual([]);
    expect(beyondEnd.result.structuredContent.total).toBe(
      full.result.structuredContent.total,
    );

    const negative = await callListObligations(44, { offset: -1 });
    expect(negative.result.isError).toBe(true);
  });

  it("pages search_clauses with offset and rejects negative offsets", async () => {
    const { POST } = await import("./route");

    async function callSearchClauses(id: number, args: Record<string, unknown>) {
      const res = await POST(
        postRpc({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "search_clauses", arguments: args },
        }),
      );
      return (await res.json()) as {
        result: {
          isError?: boolean;
          structuredContent: {
            total: number;
            offset: number;
            count: number;
            results: Array<{ chunkId: string }>;
          };
        };
      };
    }

    const full = await callSearchClauses(45, { q: "generative AI", limit: 30 });
    expect(full.result.isError).toBeFalsy();
    expect(full.result.structuredContent.total).toBeGreaterThan(10);
    expect(full.result.structuredContent.count).toBe(30);

    const firstPage = await callSearchClauses(46, { q: "generative AI", limit: 5 });
    const secondPage = await callSearchClauses(47, {
      q: "generative AI",
      limit: 5,
      offset: 5,
    });
    expect(firstPage.result.isError).toBeFalsy();
    expect(secondPage.result.isError).toBeFalsy();
    expect(firstPage.result.structuredContent.results.map((item) => item.chunkId)).toEqual(
      full.result.structuredContent.results.slice(0, 5).map((item) => item.chunkId),
    );
    expect(secondPage.result.structuredContent.results.map((item) => item.chunkId)).toEqual(
      full.result.structuredContent.results.slice(5, 10).map((item) => item.chunkId),
    );
    expect(secondPage.result.structuredContent.offset).toBe(5);
    expect(secondPage.result.structuredContent.total).toBe(
      full.result.structuredContent.total,
    );

    const beyondEnd = await callSearchClauses(48, {
      q: "generative AI",
      limit: 5,
      offset: full.result.structuredContent.total + 10,
    });
    expect(beyondEnd.result.isError).toBeFalsy();
    expect(beyondEnd.result.structuredContent.count).toBe(0);
    expect(beyondEnd.result.structuredContent.results).toEqual([]);
    expect(beyondEnd.result.structuredContent.total).toBe(
      full.result.structuredContent.total,
    );

    const negative = await callSearchClauses(49, { q: "generative AI", offset: -1 });
    expect(negative.result.isError).toBe(true);
  });

  it("pages search_court_requirements with offset and rejects negative offsets", async () => {
    const { POST } = await import("./route");

    async function callSearchCourtRequirements(id: number, args: Record<string, unknown>) {
      const res = await POST(
        postRpc({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "search_court_requirements", arguments: args },
        }),
      );
      return (await res.json()) as {
        result: {
          isError?: boolean;
          structuredContent: {
            total: number;
            offset: number;
            count: number;
            requirements: Array<{ id: string }>;
          };
        };
      };
    }

    const full = await callSearchCourtRequirements(50, { limit: 100 });
    expect(full.result.isError).toBeFalsy();
    expect(full.result.structuredContent.total).toBeGreaterThan(10);

    const firstPage = await callSearchCourtRequirements(51, { limit: 5 });
    const secondPage = await callSearchCourtRequirements(52, {
      limit: 5,
      offset: 5,
    });
    expect(firstPage.result.isError).toBeFalsy();
    expect(secondPage.result.isError).toBeFalsy();
    expect(
      firstPage.result.structuredContent.requirements.map((item) => item.id),
    ).toEqual(
      full.result.structuredContent.requirements.slice(0, 5).map((item) => item.id),
    );
    expect(
      secondPage.result.structuredContent.requirements.map((item) => item.id),
    ).toEqual(
      full.result.structuredContent.requirements.slice(5, 10).map((item) => item.id),
    );
    expect(secondPage.result.structuredContent.offset).toBe(5);
    expect(secondPage.result.structuredContent.total).toBe(
      full.result.structuredContent.total,
    );

    const beyondEnd = await callSearchCourtRequirements(53, {
      limit: 5,
      offset: full.result.structuredContent.total + 10,
    });
    expect(beyondEnd.result.isError).toBeFalsy();
    expect(beyondEnd.result.structuredContent.count).toBe(0);
    expect(beyondEnd.result.structuredContent.requirements).toEqual([]);
    expect(beyondEnd.result.structuredContent.total).toBe(
      full.result.structuredContent.total,
    );

    const negative = await callSearchCourtRequirements(54, { offset: -1 });
    expect(negative.result.isError).toBe(true);
  });

  it("pages search_developments with offset and rejects negative offsets", async () => {
    const { POST } = await import("./route");

    async function callSearchDevelopments(id: number, args: Record<string, unknown>) {
      const res = await POST(
        postRpc({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "search_developments", arguments: args },
        }),
      );
      return (await res.json()) as {
        result: {
          isError?: boolean;
          structuredContent: {
            total: number;
            offset: number;
            count: number;
            developments: Array<{ id: string }>;
          };
        };
      };
    }

    const full = await callSearchDevelopments(55, { limit: 100 });
    expect(full.result.isError).toBeFalsy();
    expect(full.result.structuredContent.total).toBeGreaterThan(10);

    const firstPage = await callSearchDevelopments(56, { limit: 5 });
    const secondPage = await callSearchDevelopments(57, { limit: 5, offset: 5 });
    expect(firstPage.result.isError).toBeFalsy();
    expect(secondPage.result.isError).toBeFalsy();
    expect(
      firstPage.result.structuredContent.developments.map((item) => item.id),
    ).toEqual(
      full.result.structuredContent.developments.slice(0, 5).map((item) => item.id),
    );
    expect(
      secondPage.result.structuredContent.developments.map((item) => item.id),
    ).toEqual(
      full.result.structuredContent.developments.slice(5, 10).map((item) => item.id),
    );
    expect(secondPage.result.structuredContent.offset).toBe(5);
    expect(secondPage.result.structuredContent.total).toBe(
      full.result.structuredContent.total,
    );

    const beyondEnd = await callSearchDevelopments(58, {
      limit: 5,
      offset: full.result.structuredContent.total + 10,
    });
    expect(beyondEnd.result.isError).toBeFalsy();
    expect(beyondEnd.result.structuredContent.count).toBe(0);
    expect(beyondEnd.result.structuredContent.developments).toEqual([]);
    expect(beyondEnd.result.structuredContent.total).toBe(
      full.result.structuredContent.total,
    );

    const negative = await callSearchDevelopments(59, { offset: -1 });
    expect(negative.result.isError).toBe(true);
  });

  it("handles unknown tools, invalid arguments, unknown methods, invalid JSON, and oversized payloads", async () => {
    const { POST } = await import("./route");

    const unknownTool = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: { name: "record_decision", arguments: {} },
      }),
    );
    expect(await unknownTool.json()).toEqual({
      jsonrpc: "2.0",
      id: 20,
      error: { code: -32602, message: "Unknown tool" },
    });

    const invalidArgs = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: { name: "list_obligations", arguments: { status: "rejected" } },
      }),
    );
    const invalidArgsBody = (await invalidArgs.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(invalidArgsBody.result.isError).toBe(true);

    const unknownMethod = await POST(
      postRpc({ jsonrpc: "2.0", id: 22, method: "resources/list" }),
    );
    expect(await unknownMethod.json()).toEqual({
      jsonrpc: "2.0",
      id: 22,
      error: { code: -32601, message: "Method not found" },
    });

    const parseError = await POST(postRpc(null, "{bad-json"));
    expect(await parseError.json()).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });

    const oversized = await POST(
      postRpc({
        jsonrpc: "2.0",
        id: 23,
        method: "ping",
        params: { pad: "x".repeat(20_000) },
      }),
    );
    expect(await oversized.json()).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Request too large" },
    });
  });

  it("enforces RATE_LIMIT_PUBLIC_API with CORS headers on 429 and serves OPTIONS and GET 405", async () => {
    mockCheckRateLimit.mockResolvedValueOnce(
      NextResponse.json(
        { error: "Too many requests", success: false },
        { status: 429, headers: { "Retry-After": "60" } },
      ),
    );
    const { POST, OPTIONS, GET } = await import("./route");

    const limitedRes = await POST(
      postRpc({ jsonrpc: "2.0", id: 30, method: "ping" }),
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("Retry-After")).toBe("60");
    expect(limitedRes.headers.get("Access-Control-Allow-Origin")).toBeTruthy();
    expect(mockCheckRateLimit).toHaveBeenCalledWith(
      expect.any(Request),
      RATE_LIMITS.publicApi,
    );

    const optionsRes = OPTIONS();
    expect(optionsRes.status).toBe(204);
    expect(optionsRes.headers.get("Access-Control-Allow-Origin")).toBeTruthy();
    expect(optionsRes.headers.get("Access-Control-Allow-Methods")).toContain(
      "POST",
    );

    const getRes = GET();
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST, OPTIONS");
    expect(getRes.headers.get("Access-Control-Allow-Origin")).toBeTruthy();
  });
});
