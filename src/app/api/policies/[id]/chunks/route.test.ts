/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const {
  getPolicyById,
  getRuleScopes,
  getSiteReuse,
  getChunkReuseOverrides,
  getPublicCourtRequirements,
  getPublicPolicyChunkBundle,
  formatChunkBundleAsJsonl,
  formatChunkBundleAsMarkdown,
  checkPublicApiRequest,
} = vi.hoisted(() => ({
  getPolicyById: vi.fn(),
  getRuleScopes: vi.fn(),
  getSiteReuse: vi.fn(),
  getChunkReuseOverrides: vi.fn(),
  getPublicCourtRequirements: vi.fn(),
  getPublicPolicyChunkBundle: vi.fn(),
  formatChunkBundleAsJsonl: vi.fn(),
  formatChunkBundleAsMarkdown: vi.fn(),
  checkPublicApiRequest: vi.fn(),
}));

vi.mock("@/lib/data-service", () => ({
  getPolicyById,
  getRuleScopes,
  getSiteReuse,
}));

vi.mock("@/lib/chunks/store", () => ({
  getChunkReuseOverrides,
  getPublicPolicyChunkBundle,
  formatChunkBundleAsJsonl,
  formatChunkBundleAsMarkdown,
}));

vi.mock("@/lib/court-requirements", () => ({
  getPublicCourtRequirements,
}));

vi.mock("@/lib/public-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/public-api")>()),
  checkPublicApiRequest,
}));

import { buildPolicy } from "@/test/factories";
import type { PolicyChunkBundle } from "@/lib/chunks/types";
import { GET, OPTIONS } from "./route";

const BUNDLE: PolicyChunkBundle = {
  schemaVersion: 1,
  policyId: "policy-1",
  policyTitle: "National AI Ethics Framework",
  jurisdiction: "federal",
  policyType: "framework",
  legalForce: null,
  sourceUrl: "https://example.gov.au/policies/national-ai-ethics-framework",
  sourceContentHash: "a".repeat(64),
  reproductionTier: "pinpoint_excerpt",
  licenceLabel: "Source reuse terms unmapped",
  generatedAt: "2026-12-01T00:00:00.000Z",
  chunkCount: 1,
  chunks: [],
};

function chunksUrl(path = "") {
  return new Request(`https://policai.org/api/policies/policy-1/chunks${path}`);
}

function getChunks(url: Request, id = "policy-1") {
  return GET(url, { params: Promise.resolve({ id }) });
}

describe("/api/policies/[id]/chunks", () => {
  beforeEach(() => {
    getPolicyById.mockReset();
    getRuleScopes.mockReset();
    getSiteReuse.mockReset();
    getChunkReuseOverrides.mockReset();
    getPublicCourtRequirements.mockReset();
    getPublicPolicyChunkBundle.mockReset();
    formatChunkBundleAsJsonl.mockReset();
    formatChunkBundleAsMarkdown.mockReset();
    checkPublicApiRequest.mockReset();
    checkPublicApiRequest.mockResolvedValue(null);
    getPolicyById.mockResolvedValue(buildPolicy({ id: "policy-1" }));
    getRuleScopes.mockResolvedValue([]);
    getSiteReuse.mockResolvedValue([]);
    getChunkReuseOverrides.mockResolvedValue([]);
    getPublicCourtRequirements.mockResolvedValue([]);
    getPublicPolicyChunkBundle.mockResolvedValue(BUNDLE);
    formatChunkBundleAsJsonl.mockReturnValue("{}\n");
    formatChunkBundleAsMarkdown.mockReturnValue("# National AI Ethics Framework\n");
  });

  it("serves the sanitised bundle as JSON with public caching and CORS headers", async () => {
    const response = await getChunks(chunksUrl());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeTruthy();
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=300");
    expect(response.headers.get("Content-Disposition")).toBeNull();
    expect(body).toEqual({ success: true, data: BUNDLE });
  });

  it("returns a no-store 404 for an unknown policy without reading any chunk source", async () => {
    getPolicyById.mockResolvedValue(null);

    const response = await getChunks(chunksUrl(), "missing");

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Policy not found",
      success: false,
    });
    expect(getPublicPolicyChunkBundle).not.toHaveBeenCalled();
    expect(getPublicCourtRequirements).not.toHaveBeenCalled();
  });

  it("reads court requirements for a practice note and passes that policy's own rule scope", async () => {
    getPolicyById.mockResolvedValue(
      buildPolicy({ id: "policy-1", type: "practice_note" }),
    );
    const scope = { policyId: "policy-1", kind: "rule", legalForce: "binding" };
    const otherScope = { policyId: "policy-2", kind: "rule", legalForce: "voluntary" };
    getRuleScopes.mockResolvedValue([otherScope, scope]);
    getPublicCourtRequirements.mockResolvedValue([]);

    await getChunks(chunksUrl());

    expect(getPublicCourtRequirements).toHaveBeenCalledWith({ policyId: "policy-1" });
    expect(getPublicPolicyChunkBundle).toHaveBeenCalledWith({
      policy: expect.objectContaining({ id: "policy-1" }),
      courtRequirements: [],
      ruleScope: scope,
      siteReuse: [],
      overrides: [],
    });
  });

  it("skips the court-requirement read for another policy type but still passes a matching rule scope", async () => {
    getPolicyById.mockResolvedValue(buildPolicy({ id: "policy-1", type: "legislation" }));
    const scope = { policyId: "policy-1", kind: "rule", legalForce: "binding" };
    getRuleScopes.mockResolvedValue([
      { policyId: "policy-2", kind: "rule", legalForce: "voluntary" },
      scope,
    ]);

    await getChunks(chunksUrl());

    expect(getPublicCourtRequirements).not.toHaveBeenCalled();
    expect(getPublicPolicyChunkBundle).toHaveBeenCalledWith(
      expect.objectContaining({ courtRequirements: [], ruleScope: scope }),
    );
  });

  it("passes no rule scope when no reviewed scope covers the requested policy", async () => {
    getRuleScopes.mockResolvedValue([
      { policyId: "policy-2", kind: "rule", legalForce: "voluntary" },
    ]);

    await getChunks(chunksUrl());

    expect(getPublicPolicyChunkBundle).toHaveBeenCalledWith(
      expect.objectContaining({ ruleScope: undefined }),
    );
  });

  it("exports JSONL for the documented format values and alias with a slug-safe filename", async () => {
    for (const [format, expected] of [
      ["jsonl", "{}\n"],
      ["ndjson", "{}\n"],
      ["JSONL", "{}\n"],
    ] as const) {
      const response = await getChunks(chunksUrl(`?format=${format}`));

      expect(formatChunkBundleAsJsonl).toHaveBeenLastCalledWith(BUNDLE);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe(
        "application/x-ndjson; charset=utf-8",
      );
      expect(response.headers.get("Content-Disposition")).toBe(
        'inline; filename="policy-1-chunks.jsonl"',
      );
      expect(await response.text()).toBe(expected);
    }
    expect(formatChunkBundleAsMarkdown).not.toHaveBeenCalled();
  });

  it("exports Markdown for the documented format values and alias", async () => {
    for (const format of ["md", "markdown", "MD"]) {
      const response = await getChunks(chunksUrl(`?format=${format}`));

      expect(formatChunkBundleAsMarkdown).toHaveBeenLastCalledWith(BUNDLE);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
      expect(response.headers.get("Content-Disposition")).toBe(
        'inline; filename="policy-1-chunks.md"',
      );
      expect(await response.text()).toBe("# National AI Ethics Framework\n");
    }
    expect(formatChunkBundleAsJsonl).not.toHaveBeenCalled();
  });

  it("follows the Accept header when no format parameter is given", async () => {
    const jsonl = await getChunks(
      new Request(chunksUrl(), { headers: { accept: "application/x-ndjson" } }),
    );
    const markdown = await getChunks(
      new Request(chunksUrl(), { headers: { accept: "text/markdown" } }),
    );

    expect(jsonl.headers.get("Content-Type")).toBe("application/x-ndjson; charset=utf-8");
    expect(markdown.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
  });

  it("prefers an explicit format parameter over a conflicting Accept header", async () => {
    const response = await getChunks(
      new Request(chunksUrl("?format=md"), {
        headers: { accept: "application/x-ndjson" },
      }),
    );

    expect(formatChunkBundleAsMarkdown).toHaveBeenCalledWith(BUNDLE);
    expect(formatChunkBundleAsJsonl).not.toHaveBeenCalled();
    expect(response.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
  });

  it("sanitises characters outside a-z, 0-9 and hyphen out of the download filename", async () => {
    getPolicyById.mockResolvedValue(
      buildPolicy({ id: "policy_1 (final)/v2" }),
    );

    const response = await getChunks(chunksUrl("?format=jsonl"), "policy_1 (final)/v2");

    expect(response.headers.get("Content-Disposition")).toBe(
      'inline; filename="policy_1__final__v2-chunks.jsonl"',
    );
  });

  it("rejects an unsupported format with a no-store 400 naming the accepted ones", async () => {
    const response = await getChunks(chunksUrl("?format=pdf"));

    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Unsupported format; use json, jsonl, or md.",
      success: false,
    });
    expect(formatChunkBundleAsJsonl).not.toHaveBeenCalled();
    expect(formatChunkBundleAsMarkdown).not.toHaveBeenCalled();
  });

  it("returns a no-store 500 when the bundle cannot be read", async () => {
    getPublicPolicyChunkBundle.mockRejectedValue(new Error("corpus unavailable"));

    const response = await getChunks(chunksUrl());

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Failed to read policy chunks",
      success: false,
    });
  });

  it("returns the rate-limit response untouched without reading the register", async () => {
    const limited = NextResponse.json(
      { error: "Too many requests", success: false },
      { status: 429 },
    );
    checkPublicApiRequest.mockResolvedValue(limited);

    const response = await getChunks(chunksUrl());

    expect(response).toBe(limited);
    expect(getPolicyById).not.toHaveBeenCalled();
    expect(getPublicPolicyChunkBundle).not.toHaveBeenCalled();
  });

  it("answers preflight with CORS and no body", async () => {
    const response = OPTIONS();

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("GET");
    expect(await response.text()).toBe("");
    expect(getPolicyById).not.toHaveBeenCalled();
  });
});