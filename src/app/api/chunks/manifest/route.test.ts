/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const { getPolicies, getChunksManifest, checkPublicApiRequest } = vi.hoisted(() => ({
  getPolicies: vi.fn(),
  getChunksManifest: vi.fn(),
  checkPublicApiRequest: vi.fn(),
}));

vi.mock("@/lib/data-service", () => ({
  getPolicies,
}));

vi.mock("@/lib/chunks/store", () => ({
  getChunksManifest,
}));

vi.mock("@/lib/public-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/public-api")>()),
  checkPublicApiRequest,
}));

import { buildPolicy } from "@/test/factories";
import { GET } from "./route";

const GENERATED_AT = "2026-12-01T00:00:00.000Z";

function manifestEntry(policyId: string, chunkCount: number) {
  return {
    policyId,
    sourceContentHash: "a".repeat(64),
    reproductionTier: "verbatim_full" as const,
    licenceLabel: "CC BY 4.0",
    chunkCount,
    generatedAt: GENERATED_AT,
    outline: [],
  };
}

describe("/api/chunks/manifest", () => {
  beforeEach(() => {
    getPolicies.mockReset();
    getChunksManifest.mockReset();
    checkPublicApiRequest.mockReset();
    checkPublicApiRequest.mockResolvedValue(null);
  });

  it("serves only entries whose policy is in the public register and counts from that filtered set", async () => {
    getPolicies.mockResolvedValue([
      buildPolicy({ id: "policy-1" }),
      buildPolicy({ id: "policy-2" }),
    ]);
    getChunksManifest.mockResolvedValue({
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      embeddingModel: "test-embedding-model",
      embeddingDimensions: 384,
      entries: [
        manifestEntry("policy-1", 3),
        manifestEntry("withdrawn-policy", 7),
        manifestEntry("policy-2", 2),
      ],
    });

    const response = await GET(
      new Request("https://policai.org/api/chunks/manifest"),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toEqual({
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      embeddingModel: "test-embedding-model",
      embeddingDimensions: 384,
      totalPoliciesInRegister: 2,
      indexedPolicies: 2,
      totalChunks: 5,
      entries: [manifestEntry("policy-1", 3), manifestEntry("policy-2", 2)],
    });
  });

  it("returns a no-store 500 when the manifest cannot be read", async () => {
    getChunksManifest.mockRejectedValue(new Error("corpus unavailable"));

    const response = await GET(
      new Request("https://policai.org/api/chunks/manifest"),
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Internal server error",
      success: false,
    });
  });

  it("returns the rate-limit response untouched without reading the manifest or register", async () => {
    const limited = NextResponse.json(
      { error: "Too many requests", success: false },
      { status: 429 },
    );
    checkPublicApiRequest.mockResolvedValue(limited);

    const response = await GET(
      new Request("https://policai.org/api/chunks/manifest"),
    );

    expect(response).toBe(limited);
    expect(getChunksManifest).not.toHaveBeenCalled();
    expect(getPolicies).not.toHaveBeenCalled();
  });
});