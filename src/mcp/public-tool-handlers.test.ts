import { describe, expect, it, vi } from "vitest";
import { buildPolicy, buildTimelineEvent } from "@/test/factories";
import {
  handleFindRules,
  handleGetPolicyChunks,
  handleListAnalysis,
  handleListObligations,
  handleListTimeline,
  handleSearchClauses,
  handleSearchCourtRequirements,
  handleSearchDevelopments,
  handleSearchPolicies,
} from "./public-tool-handlers";

function client(response: unknown, status = 200) {
  const fetch = vi.fn().mockResolvedValue(Response.json(response, { status }));
  return {
    fetch,
    options: {
      baseUrl: "https://example.test",
      fetch: fetch as unknown as typeof globalThis.fetch,
    },
  };
}

describe("public MCP tool handlers", () => {
  it("returns compact policy search results", async () => {
    const policy = buildPolicy({
      id: "policy-a",
      content: "Long policy content",
    });
    const { fetch, options } = client({
      data: [policy],
      total: 1,
      success: true,
    });

    const result = await handleSearchPolicies(
      { query: "assurance", limit: 10 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/policies?search=assurance",
    );
    expect(result.total).toBe(1);
    expect(result.policies[0]).toMatchObject({
      id: "policy-a",
      title: policy.title,
      policaiUrl: "https://policai.org/policies/policy-a",
    });
    expect(result.policies[0]).not.toHaveProperty("content");
    expect(result.policies[0]).not.toHaveProperty("verification");
  });

  it("forwards bounded development filters", async () => {
    const development = {
      id: "development-a",
      title: "New AI assurance guidance",
      jurisdiction: "federal",
      detectedAt: "2026-08-01T00:00:00.000Z",
      relevanceScore: 0.55,
      classification: "heuristic",
      status: "detected",
      url: "https://example.gov.au/guidance",
      verification: { status: "needs_review" },
    };
    const { fetch, options } = client({
      data: [development],
      total: 1,
      success: true,
    });

    const result = await handleSearchDevelopments(
      {
        query: "assurance",
        since: "2026-08-01",
        limit: 5,
      },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/developments?search=assurance&since=2026-08-01&limit=5",
    );
    expect(result.developments).toEqual([
      expect.objectContaining({
        id: "development-a",
        verificationStatus: "needs_review",
      }),
    ]);
  });

  it("forwards offset when paginating developments", async () => {
    const { fetch, options } = client({ data: [], total: 0, success: true });

    const result = await handleSearchDevelopments(
      { status: "detected", limit: 5, offset: 10 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/developments?status=detected&limit=5&offset=10",
    );
    expect(result.offset).toBe(10);
    expect(result.developments).toEqual([]);
  });

  it("returns source-anchored court requirements", async () => {
    const requirement = {
      id: "requirement-a",
      policyId: "policy-a",
      actor: "Judicial officers",
      modality: "must_not",
      action: "Use generative AI to formulate reasons.",
      source: {
        url: "https://example.gov.au/guidance",
        contentHash: "a".repeat(64),
        locator: "paragraph 4",
        quote: "Judicial officers must not use generative AI.",
      },
    };
    const { fetch, options } = client({
      data: [requirement],
      total: 1,
      success: true,
    });

    const result = await handleSearchCourtRequirements(
      { jurisdiction: "nsw", actor: "judicial", limit: 10 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/court-requirements?jurisdiction=nsw&actor=judicial&limit=10",
    );
    expect(result).toEqual({
      total: 1,
      offset: 0,
      count: 1,
      requirements: [requirement],
    });
  });

  it("forwards offset when paginating court requirements", async () => {
    const { fetch, options } = client({ data: [], total: 0, success: true });

    const result = await handleSearchCourtRequirements(
      { jurisdiction: "nsw", limit: 10, offset: 30 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/court-requirements?jurisdiction=nsw&limit=10&offset=30",
    );
    expect(result.offset).toBe(30);
    expect(result.requirements).toEqual([]);
  });

  it("lists verified non-court obligations via /api/obligations", async () => {
    const obligation = {
      id: "ob-1",
      policyId: "policy-a",
      domain: "privacy",
      actor: "APP entity",
      modality: "must",
      action: "Disclose ADM use.",
      conditions: [],
      exceptions: [],
      topics: ["privacy"],
      status: "verified",
      sourceUrl: "https://www.legislation.gov.au/C2024A00128/asmade/text",
      policaiUrl: "https://policai.org/policies/policy-a",
      source: {
        url: "https://www.legislation.gov.au/C2024A00128/asmade/text",
        contentHash: "a".repeat(64),
        locator: "APP 1.7",
        quote: "The APP privacy policy must contain the information.",
      },
    };
    const { fetch, options } = client({
      data: [obligation],
      total: 1,
      success: true,
    });

    const result = await handleListObligations(
      { domain: "privacy", jurisdiction: "federal", limit: 25 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/obligations?domain=privacy&jurisdiction=federal&limit=25",
    );
    expect(result.notice).toContain("not provide legal advice");
    expect(result.total).toBe(1);
    expect(result.obligations).toEqual([obligation]);
  });

  it("forwards offset when paginating obligations", async () => {
    const { fetch, options } = client({ data: [], total: 0, success: true });

    const result = await handleListObligations(
      { domain: "privacy", limit: 25, offset: 50 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/obligations?domain=privacy&limit=25&offset=50",
    );
    expect(result.offset).toBe(50);
    expect(result.obligations).toEqual([]);
  });

  it("finds rules with official sourceUrl and policaiUrl provenance", async () => {
    const { fetch, options } = client({
      data: [
        {
          force: "binding",
          rules: [
            {
              policy: {
                id: "policy-a",
                title: "Privacy Act 1988",
                jurisdiction: "federal",
                status: "active",
              },
              rule: {
                policyId: "policy-a",
                kind: "rule",
                legalForce: "binding",
                appliesTo: ["privacy_act_entity"],
                scope: {
                  quote: "Applies to APP entities.",
                  pinpoint: "s 6C",
                  url: "https://www.legislation.gov.au/C2004A03712/latest/text",
                },
                review: {
                  status: "reviewed",
                  draftedBy: "agent",
                  draftedAt: "2026-11-01",
                  reviewedBy: "Daniel Alkurdi",
                  reviewedAt: "2026-11-02",
                },
              },
            },
          ],
        },
      ],
      total: 1,
      success: true,
    });

    const result = await handleFindRules(
      { audiences: ["privacy_act_entity"], jurisdictions: ["nsw"] },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/rule-finder?who=privacy_act_entity&j=nsw",
    );
    expect(result.groups[0]?.rules[0]).toMatchObject({
      policyId: "policy-a",
      sourceUrl: "https://www.legislation.gov.au/C2004A03712/latest/text",
      policaiUrl: "https://policai.org/policies/policy-a",
    });
  });

  it("searches clauses and attaches policaiUrl provenance", async () => {
    const { fetch, options } = client({
      mode: "lexical",
      total: 1,
      data: [
        {
          chunkId: "policy-a::app-1-7",
          policyId: "policy-a",
          policyTitle: "Privacy Act",
          jurisdiction: "federal",
          policyType: "legislation",
          legalForce: "binding",
          locator: "APP 1.7",
          anchorSlug: "app-1-7",
          headingPath: ["APP 1.7"],
          clauseKind: "obligation",
          reproductionTier: "verbatim_full",
          licenceLabel: "CC BY 4.0",
          excerpt: "Excerpt",
          citation: "Privacy Act, APP 1.7",
          sourceUrl: "https://www.legislation.gov.au/C2024A00128/asmade/text",
          sourceContentHash: "a".repeat(64),
          chunkHash: "b".repeat(64),
          score: 8.5,
        },
      ],
      success: true,
    });

    const result = await handleSearchClauses(
      { q: "automated decision", jurisdiction: "federal", limit: 5 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/search/clauses?q=automated+decision&jurisdiction=federal&limit=5",
    );
    expect(result.results[0]?.policaiUrl).toBe(
      "https://policai.org/policies/policy-a",
    );
  });

  it("forwards offset when paginating clauses", async () => {
    const { fetch, options } = client({
      mode: "lexical",
      total: 0,
      data: [],
      success: true,
    });

    const result = await handleSearchClauses(
      { q: "generative AI", limit: 5, offset: 50 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/search/clauses?q=generative+AI&limit=5&offset=50",
    );
    expect(result.offset).toBe(50);
    expect(result.results).toEqual([]);
  });

  it("fetches and slices policy chunks with provenance", async () => {
    const { fetch, options } = client({
      data: {
        schemaVersion: 1,
        policyId: "policy-a",
        policyTitle: "Policy A",
        jurisdiction: "federal",
        policyType: "guideline",
        legalForce: "voluntary",
        sourceUrl: "https://www.ai.gov.au/guidance",
        sourceContentHash: "a".repeat(64),
        reproductionTier: "pinpoint_excerpt",
        licenceLabel: "CC BY 4.0",
        generatedAt: "2026-12-03T00:00:00.000Z",
        chunkCount: 2,
        chunks: [
          { id: "policy-a::c1", clauseKind: "scope", locator: "s 1" },
          { id: "policy-a::c2", clauseKind: "obligation", locator: "s 2" },
        ],
      },
      success: true,
    });

    const result = await handleGetPolicyChunks(
      { policyId: "policy-a", clauseKind: "obligation", limit: 10 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/policies/policy-a/chunks?format=json",
    );
    expect(result.totalChunks).toBe(1);
    expect(result.policaiUrl).toBe("https://policai.org/policies/policy-a");
    expect(result.chunks).toHaveLength(1);
  });

  it("lists published analysis metadata with policy citation links", async () => {
    const { fetch, options } = client({
      data: [
        {
          slug: "adm-explainer",
          type: "explainer",
          title: "ADM Explainer",
          summary: "Overview of APP 1.7.",
          publishedAt: "2026-11-10",
          cites: ["policy-a"],
          sources: ["https://www.legislation.gov.au/C2024A00128/asmade/text"],
          sourceUnderReview: false,
        },
      ],
      total: 1,
      success: true,
    });

    const result = await handleListAnalysis(
      { type: "explainer", query: "ADM", limit: 5 },
      options,
    );

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://example.test/api/analysis?type=explainer&search=ADM",
    );
    expect(result.articles[0]).toMatchObject({
      slug: "adm-explainer",
      policaiUrl: "https://policai.org/analysis/adm-explainer",
      sourceUrl: "https://www.legislation.gov.au/C2024A00128/asmade/text",
      cites: [
        {
          policyId: "policy-a",
          policaiUrl: "https://policai.org/policies/policy-a",
        },
      ],
    });
  });

  it("reports public API errors without leaking response bodies", async () => {
    const { options } = client(
      { error: "Invalid filter", success: false },
      400,
    );

    await expect(handleSearchPolicies({}, options)).rejects.toThrow(
      "Invalid filter",
    );
  });

  it("reports non-JSON upstream failures clearly", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response("Bad gateway", { status: 502 }));

    await expect(
      handleSearchPolicies(
        {},
        {
          baseUrl: "https://example.test",
          fetch: fetch as unknown as typeof globalThis.fetch,
        },
      ),
    ).rejects.toThrow("invalid JSON (HTTP 502)");
  });

  it("lists timeline events newest first before applying the limit", async () => {
    const { options } = client({
      data: [
        buildTimelineEvent({ id: "old", date: "2019-01-01" }),
        buildTimelineEvent({ id: "new", date: "2026-10-01" }),
        buildTimelineEvent({ id: "mid", date: "2024-05-01" }),
      ],
      total: 3,
      success: true,
    });

    const result = await handleListTimeline({ limit: 2 }, options);

    expect(result.events.map((event) => event.id)).toEqual(["new", "mid"]);
    expect(result.total).toBe(3);
  });
});
