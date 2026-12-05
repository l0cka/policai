import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import type { InstrumentObligation } from "@/lib/obligations";
import { buildPolicy } from "@/test/factories";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_DRIFTED = "c".repeat(64);

const mockCheckPublicApiRequest = vi.fn<
  (request?: Request) => Promise<NextResponse | null>
>(async () => null);
const mockGetObligations = vi.fn<() => Promise<InstrumentObligation[]>>();
const mockGetPolicies = vi.fn();

vi.mock("@/lib/public-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/public-api")>()),
  checkPublicApiRequest: (request?: Request) =>
    mockCheckPublicApiRequest(request),
}));

vi.mock("@/lib/data-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data-service")>()),
  getObligations: () => mockGetObligations(),
  getPolicies: () => mockGetPolicies(),
}));

const privacyPolicy = buildPolicy({
  id: "federal-privacy-act",
  title: "Privacy Act 1988",
  jurisdiction: "federal",
  status: "active",
  agencies: ["OAIC"],
  sourceUrl: "https://www.legislation.gov.au/C2024A00128/asmade/text",
  lastReviewedAt: "2026-11-15T00:00:00.000Z",
  verification: {
    status: "verified",
    checkedAt: "2026-11-15T00:00:00.000Z",
    checkedBy: "Daniel Alkurdi",
    method: "manual",
    source: {
      url: "https://www.legislation.gov.au/C2024A00128/asmade/text",
      contentHash: HASH_A,
    },
  },
});

const nswPolicy = buildPolicy({
  id: "nsw-aiaf",
  title: "NSW AI Assessment Framework",
  jurisdiction: "nsw",
  status: "active",
  agencies: ["Digital NSW"],
  sourceUrl: "https://www.digital.nsw.gov.au/policy/ai/aiaf",
  verification: {
    status: "verified",
    checkedAt: "2026-11-10T00:00:00.000Z",
    checkedBy: "Daniel Alkurdi",
    method: "manual",
    source: {
      url: "https://www.digital.nsw.gov.au/policy/ai/aiaf",
      contentHash: HASH_B,
    },
  },
});

const sampleObligations: InstrumentObligation[] = [
  {
    id: "ob-verified-privacy",
    policyId: "federal-privacy-act",
    domain: "privacy",
    actor: "APP entity",
    modality: "must",
    action: "Include automated decision-making disclosures in the APP privacy policy.",
    conditions: ["Computer program substantially assists a covered decision"],
    exceptions: [],
    topics: ["privacy", "automated-decision-making"],
    source: {
      url: "https://www.legislation.gov.au/C2024A00128/asmade/text",
      contentHash: HASH_A,
      locator: "APP 1.7",
      quote: "The APP privacy policy of an APP entity must contain the information.",
    },
    extraction: {
      method: "manual",
      extractedAt: "2026-11-20T00:00:00.000Z",
      extractedBy: "internal-agent",
    },
    verification: {
      status: "verified",
      reviewedAt: "2026-11-21T00:00:00.000Z",
      reviewedBy: "Daniel Alkurdi",
      notes: "internal editorial note",
    },
  },
  {
    id: "ob-pending-nsw",
    policyId: "nsw-aiaf",
    domain: "government",
    actor: "NSW Government agencies",
    modality: "must",
    action: "Apply the NSW AI Assessment Framework.",
    conditions: ["In-scope AI deployment"],
    exceptions: [],
    topics: ["government-ai", "assurance"],
    source: {
      url: "https://www.digital.nsw.gov.au/policy/ai/aiaf",
      contentHash: HASH_B,
      locator: "Section 2",
      quote: "All NSW Government agencies must apply the AI Assessment Framework.",
    },
    extraction: {
      method: "ai",
      extractedAt: "2026-11-22T00:00:00.000Z",
      extractedBy: "local-model",
    },
    verification: {
      status: "pending_review",
    },
  },
  {
    id: "ob-rejected",
    policyId: "federal-privacy-act",
    domain: "privacy",
    actor: "APP entity",
    modality: "must_not",
    action: "Rejected entry.",
    conditions: [],
    exceptions: [],
    topics: ["privacy"],
    source: {
      url: "https://www.legislation.gov.au/C2024A00128/asmade/text",
      contentHash: HASH_A,
      locator: "APP 1.9",
      quote: "Rejected quote.",
    },
    extraction: {
      method: "ai",
      extractedAt: "2026-11-20T00:00:00.000Z",
      extractedBy: "local-model",
    },
    verification: {
      status: "rejected",
      reviewedAt: "2026-11-21T00:00:00.000Z",
      reviewedBy: "Daniel Alkurdi",
      notes: "incorrect",
    },
  },
  {
    id: "ob-drifted-hash",
    policyId: "federal-privacy-act",
    domain: "privacy",
    actor: "APP entity",
    modality: "must",
    action: "Stale hash obligation.",
    conditions: [],
    exceptions: [],
    topics: ["privacy"],
    source: {
      url: "https://www.legislation.gov.au/C2024A00128/asmade/text",
      contentHash: HASH_DRIFTED,
      locator: "APP 1.8",
      quote: "Drifted quote.",
    },
    extraction: {
      method: "manual",
      extractedAt: "2026-11-20T00:00:00.000Z",
      extractedBy: "agent",
    },
    verification: {
      status: "verified",
      reviewedAt: "2026-11-21T00:00:00.000Z",
      reviewedBy: "Daniel Alkurdi",
    },
  },
  {
    id: "ob-court-excluded",
    policyId: "federal-privacy-act",
    domain: "court",
    actor: "Litigants",
    modality: "must",
    action: "Court obligation should stay on court-requirements.",
    conditions: [],
    exceptions: [],
    topics: ["courts"],
    source: {
      url: "https://www.legislation.gov.au/C2024A00128/asmade/text",
      contentHash: HASH_A,
      locator: "para 1",
      quote: "Court quote.",
    },
    extraction: {
      method: "manual",
      extractedAt: "2026-11-20T00:00:00.000Z",
      extractedBy: "agent",
    },
    verification: {
      status: "verified",
      reviewedAt: "2026-11-21T00:00:00.000Z",
      reviewedBy: "Daniel Alkurdi",
    },
  },
];

describe("GET /api/obligations", () => {
  beforeEach(() => {
    mockCheckPublicApiRequest.mockResolvedValue(null);
    mockGetObligations.mockResolvedValue(sampleObligations);
    mockGetPolicies.mockResolvedValue([privacyPolicy, nswPolicy]);
  });

  it("returns hash-anchored non-court obligations with provenance and strips internal fields", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request("https://policai.org/api/obligations"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeTruthy();

    const body = (await response.json()) as {
      data: Array<Record<string, unknown>>;
      total: number;
      success: boolean;
    };

    expect(body.success).toBe(true);
    expect(body.total).toBe(2);
    expect(body.data.map((item) => item.id)).toEqual([
      "ob-pending-nsw",
      "ob-verified-privacy",
    ]);

    const privacy = body.data.find((item) => item.id === "ob-verified-privacy");
    expect(privacy).toEqual({
      id: "ob-verified-privacy",
      policyId: "federal-privacy-act",
      domain: "privacy",
      actor: "APP entity",
      modality: "must",
      action:
        "Include automated decision-making disclosures in the APP privacy policy.",
      conditions: ["Computer program substantially assists a covered decision"],
      exceptions: [],
      topics: ["privacy", "automated-decision-making"],
      status: "verified",
      sourceUrl: "https://www.legislation.gov.au/C2024A00128/asmade/text",
      policaiUrl: "https://policai.org/policies/federal-privacy-act",
      source: {
        url: "https://www.legislation.gov.au/C2024A00128/asmade/text",
        contentHash: HASH_A,
        locator: "APP 1.7",
        quote:
          "The APP privacy policy of an APP entity must contain the information.",
      },
      reviewedAt: "2026-11-21T00:00:00.000Z",
      policy: {
        id: "federal-privacy-act",
        title: "Privacy Act 1988",
        jurisdiction: "federal",
        agencies: ["OAIC"],
        status: "active",
        lastReviewedAt: "2026-11-15T00:00:00.000Z",
        sourceUrl: "https://www.legislation.gov.au/C2024A00128/asmade/text",
        policaiUrl: "https://policai.org/policies/federal-privacy-act",
      },
    });
    expect(privacy).not.toHaveProperty("extraction");
    expect(privacy).not.toHaveProperty("verification");
  });

  it("supports domain, jurisdiction, policyId, modality, status, q, and limit filters", async () => {
    const { GET } = await import("./route");

    const byStatus = await GET(
      new Request("https://policai.org/api/obligations?status=verified"),
    );
    const statusBody = (await byStatus.json()) as {
      data: Array<{ id: string }>;
      total: number;
    };
    expect(statusBody.total).toBe(1);
    expect(statusBody.data[0]?.id).toBe("ob-verified-privacy");

    const byJurisdictionAndQ = await GET(
      new Request(
        "https://policai.org/api/obligations?jurisdiction=nsw&domain=government&modality=must&policyId=nsw-aiaf&q=assessment&limit=1",
      ),
    );
    const qBody = (await byJurisdictionAndQ.json()) as {
      data: Array<{ id: string }>;
      total: number;
    };
    expect(qBody.total).toBe(1);
    expect(qBody.data[0]?.id).toBe("ob-pending-nsw");

    const limited = await GET(
      new Request("https://policai.org/api/obligations?limit=1"),
    );
    const limitBody = (await limited.json()) as {
      data: Array<{ id: string }>;
      total: number;
    };
    expect(limitBody.total).toBe(2);
    expect(limitBody.data).toHaveLength(1);
  });

  it("paginates with offset while total stays the full match count", async () => {
    const { GET } = await import("./route");

    const secondPage = await GET(
      new Request("https://policai.org/api/obligations?limit=1&offset=1"),
    );
    const secondBody = (await secondPage.json()) as {
      data: Array<{ id: string }>;
      total: number;
    };
    expect(secondBody.total).toBe(2);
    expect(secondBody.data.map((item) => item.id)).toEqual([
      "ob-verified-privacy",
    ]);

    const pastEnd = await GET(
      new Request("https://policai.org/api/obligations?offset=99"),
    );
    const pastEndBody = (await pastEnd.json()) as {
      data: Array<{ id: string }>;
      total: number;
    };
    expect(pastEndBody.total).toBe(2);
    expect(pastEndBody.data).toEqual([]);

    const emptyOffset = await GET(
      new Request("https://policai.org/api/obligations?offset="),
    );
    const emptyOffsetBody = (await emptyOffset.json()) as {
      data: Array<{ id: string }>;
    };
    expect(emptyOffsetBody.data.map((item) => item.id)).toEqual([
      "ob-pending-nsw",
      "ob-verified-privacy",
    ]);
  });

  it("rejects negative and non-integer offsets with HTTP 400", async () => {
    const { GET } = await import("./route");

    const negative = await GET(
      new Request("https://policai.org/api/obligations?offset=-1"),
    );
    expect(negative.status).toBe(400);

    const fractional = await GET(
      new Request("https://policai.org/api/obligations?offset=1.5"),
    );
    expect(fractional.status).toBe(400);

    const notANumber = await GET(
      new Request("https://policai.org/api/obligations?offset=abc"),
    );
    expect(notANumber.status).toBe(400);
  });

  it("rejects invalid filter values and limits over 200 with HTTP 400", async () => {
    const { GET } = await import("./route");

    const badDomain = await GET(
      new Request("https://policai.org/api/obligations?domain=unknown"),
    );
    expect(badDomain.status).toBe(400);

    const rejectedStatus = await GET(
      new Request("https://policai.org/api/obligations?status=rejected"),
    );
    expect(rejectedStatus.status).toBe(400);

    const badLimitZero = await GET(
      new Request("https://policai.org/api/obligations?limit=0"),
    );
    expect(badLimitZero.status).toBe(400);

    const badLimitOver = await GET(
      new Request("https://policai.org/api/obligations?limit=201"),
    );
    expect(badLimitOver.status).toBe(400);

    const longQuery = await GET(
      new Request(`https://policai.org/api/obligations?q=${"a".repeat(201)}`),
    );
    expect(longQuery.status).toBe(400);
  });

  it("returns a no-store 500 when the register cannot be read", async () => {
    mockGetObligations.mockRejectedValue(new Error("corpus unavailable"));
    const { GET } = await import("./route");

    const response = await GET(new Request("https://policai.org/api/obligations"));

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Internal server error",
      success: false,
    });
  });

  it("enforces RATE_LIMIT_PUBLIC_API via checkPublicApiRequest", async () => {
    mockCheckPublicApiRequest.mockResolvedValueOnce(
      NextResponse.json(
        { error: "Too many requests", success: false },
        { status: 429, headers: { "Retry-After": "60" } },
      ),
    );
    const { GET } = await import("./route");
    const response = await GET(new Request("https://policai.org/api/obligations"));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
  });

  it("serves CORS preflight headers on OPTIONS", async () => {
    const { OPTIONS } = await import("./route");
    const response = OPTIONS();
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeTruthy();
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("GET");
  });
});
