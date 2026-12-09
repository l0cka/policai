/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDevelopments } = vi.hoisted(() => ({
  getDevelopments: vi.fn(),
}));

vi.mock("@/lib/data-service", () => ({
  getDevelopments,
}));

import { GET } from "./route";

describe("/api/developments", () => {
  beforeEach(() => {
    getDevelopments.mockReset();
  });

  it("returns bounded developments with supported filters", async () => {
    const developments = [
      {
        id: "development-a",
        title: "AI policy update",
        url: "https://example.gov.au/ai-policy",
        sourceId: "source-a",
        sourceName: "Example agency",
        jurisdiction: "federal",
        detectedAt: "2026-08-02T00:00:00.000Z",
        relevanceScore: 0.55,
        classification: "heuristic",
        assessment: {
          method: "heuristic",
          assessedAt: "2026-08-02T00:00:00.000Z",
          promptVersion: "test-v1",
        },
        verification: {
          status: "needs_review",
          source: { url: "https://example.gov.au/ai-policy" },
        },
        status: "detected",
      },
    ];
    getDevelopments.mockResolvedValue(developments);

    const response = await GET(
      new Request(
        "https://example.com/api/developments?jurisdiction=federal&status=detected&search=policy&since=2026-08-01&limit=25",
      ),
    );

    expect(getDevelopments).toHaveBeenCalledWith({
      jurisdiction: "federal",
      status: "detected",
      search: "policy",
      since: "2026-08-01",
    });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeTruthy();
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=300");
    await expect(response.json()).resolves.toEqual({
      data: developments,
      total: 1,
      success: true,
    });
  });

  it("trims the search filter before matching", async () => {
    getDevelopments.mockResolvedValue([]);

    const response = await GET(
      new Request("https://example.com/api/developments?search=%20policy%20"),
    );

    expect(response.status).toBe(200);
    expect(getDevelopments).toHaveBeenCalledWith(
      expect.objectContaining({ search: "policy" }),
    );
  });

  it("treats a whitespace-only search filter as absent", async () => {
    getDevelopments.mockResolvedValue([]);

    const response = await GET(
      new Request("https://example.com/api/developments?search=%20%20"),
    );

    expect(response.status).toBe(200);
    expect(getDevelopments).toHaveBeenCalledWith(
      expect.objectContaining({ search: undefined }),
    );
  });

  it("reports the matching total, not the page size", async () => {
    getDevelopments.mockResolvedValue([{ id: "a" }, { id: "b" }, { id: "c" }]);

    const response = await GET(
      new Request("https://example.com/api/developments?limit=2"),
    );
    const body = await response.json();

    expect(body.data.map((d: { id: string }) => d.id)).toEqual(["a", "b"]);
    expect(body.total).toBe(3);
  });

  it("serves later pages with offset while keeping the full total", async () => {
    getDevelopments.mockResolvedValue([{ id: "a" }, { id: "b" }, { id: "c" }]);

    const response = await GET(
      new Request("https://example.com/api/developments?limit=2&offset=1"),
    );
    const body = await response.json();

    expect(body.data.map((d: { id: string }) => d.id)).toEqual(["b", "c"]);
    expect(body.total).toBe(3);
  });

  it("returns an empty page when offset is past the end", async () => {
    getDevelopments.mockResolvedValue([{ id: "a" }]);

    const response = await GET(
      new Request("https://example.com/api/developments?offset=10"),
    );
    const body = await response.json();

    expect(body.data).toEqual([]);
    expect(body.total).toBe(1);
  });

  it("rejects a negative or fractional offset", async () => {
    for (const offset of ["-1", "1.5"]) {
      const response = await GET(
        new Request(`https://example.com/api/developments?offset=${offset}`),
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: "Offset must be an integer of 0 or more.",
        success: false,
      });
    }
    expect(getDevelopments).not.toHaveBeenCalled();
  });

  it("returns a no-store 500 when the register cannot be read", async () => {
    getDevelopments.mockRejectedValue(new Error("corpus unavailable"));

    const response = await GET(
      new Request("https://example.com/api/developments"),
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Internal server error",
      success: false,
    });
  });

  it("rejects invalid public filters", async () => {
    const response = await GET(
      new Request(
        "https://example.com/api/developments?status=dismissed&limit=0",
      ),
    );

    expect(response.status).toBe(400);
    expect(getDevelopments).not.toHaveBeenCalled();
  });
});
