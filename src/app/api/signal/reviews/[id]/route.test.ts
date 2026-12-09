/* @vitest-environment node */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PolicyDraft, SourceReview } from "@/types";
import { getJurisdictionName, getPolicyTypeName } from "@/types";

const { getSourceReviewById } = vi.hoisted(() => ({
	getSourceReviewById: vi.fn(),
}));

vi.mock("@/lib/data-service", () => ({ getSourceReviewById }));

import { GET, OPTIONS } from "./route";

const SOURCE_URL = "https://www.example.gov.au/ai-policy";
const TOKEN = "signal-secret";

function review(overrides: Partial<SourceReview> = {}): SourceReview {
	const draft = {
		id: "signal-test-policy",
		title: "Signal test AI policy",
		description: "A source-backed policy description.",
		jurisdiction: "federal",
		type: "policy",
		status: "active",
		agencies: [],
		sourceUrl: SOURCE_URL,
		content: "Key policy details.",
		aiSummary: "Machine-assisted summary.",
		tags: [],
		themes: ["ai-governance", "generative-ai"],
		dates: [
			{
				type: "published",
				date: "2026-07-01",
				precision: "day",
				primary: true,
			},
		],
		effectiveDate: "2026-07-01",
		createdAt: "2026-07-16T00:00:00.000Z",
		updatedAt: "2026-07-16T00:00:00.000Z",
	} as PolicyDraft;
	return {
		id: "rev-main",
		sourceUrl: SOURCE_URL,
		title: "Signal test AI policy",
		entryKind: "policy",
		status: "pending_review",
		discoveredAt: "2026-07-16T00:00:00.000Z",
		createdBy: "collector",
		analysis: {
			isRelevant: true,
			relevanceScore: 0.65,
			suggestedType: "policy",
			suggestedJurisdiction: "federal",
			summary: "A source-backed policy description.",
		},
		sourceEvidence: {
			url: SOURCE_URL,
			retrievedAt: "2026-07-16T00:00:00.000Z",
			contentHash: "a".repeat(64),
		},
		proposedRecord: draft,
		updatedAt: "2026-07-16T00:00:00.000Z",
		...overrides,
	};
}

const REVIEW = review();
let ip = 0;

async function request(
	id = "rev-main",
	options: { token?: string | null; clientIp?: string } = {},
) {
	const headers: Record<string, string> = {
		"cf-connecting-ip": options.clientIp ?? `10.7.0.${++ip}`,
	};
	const token = options.token === undefined ? TOKEN : options.token;
	if (token !== null) headers.authorization = `Bearer ${token}`;
	return GET(
		new Request("http://localhost/api/signal/reviews", { headers }),
		{ params: Promise.resolve({ id }) },
	);
}

beforeEach(() => {
	getSourceReviewById.mockReset();
	getSourceReviewById.mockImplementation(async (id: string) =>
		id === REVIEW.id ? REVIEW : null,
	);
	vi.stubEnv("POLICAI_SIGNAL_TOKEN", TOKEN);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("GET /api/signal/reviews/[id]", () => {
	it("returns the dry-run preview envelope with no-store and default CORS", async () => {
		const response = await request();

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(response.headers.get("access-control-allow-origin")).toBe("*");
		expect(await response.json()).toMatchObject({
			success: true,
			dryRun: true,
			ok: true,
			review: {
				id: "rev-main",
				status: "pending_review",
				title: REVIEW.title,
				sourceUrl: SOURCE_URL,
				entryKind: "policy",
				themes: ["ai-governance", "generative-ai"],
				type: "policy",
				jurisdiction: getJurisdictionName("federal"),
				change: `Would add a new ${getPolicyTypeName("policy").toLowerCase()} record.`,
			},
			approve: { allowed: false },
			dismiss: { allowed: true, blockers: [], noopIf: null },
		});
		expect(getSourceReviewById).toHaveBeenCalledWith("rev-main");
	});

	it("names the passkey route as the reason approval is not allowed", async () => {
		const body = await (await request()).json();

		expect(body.approve.reason).toContain("passkey");
		expect(body.approve.reason).toContain("/approve");
	});

	it("performs no fetches for a preview", async () => {
		const fetchSpy = vi.fn();
		vi.stubGlobal("fetch", fetchSpy);

		const response = await request();

		expect(response.status).toBe(200);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("trims the route id before looking the review up", async () => {
		const response = await request("  rev-main  ");

		expect(response.status).toBe(200);
		expect(getSourceReviewById).toHaveBeenCalledWith("rev-main");
	});

	it("404s with a not_found code for an unknown review", async () => {
		const response = await request("rev-missing");

		expect(response.status).toBe(404);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(await response.json()).toEqual({
			success: false,
			error: "Source review rev-missing not found",
			code: "not_found",
		});
	});

	it("401s without or with a wrong bearer token and never reads the review", async () => {
		const missing = await request("rev-main", { token: null });
		const wrong = await request("rev-main", { token: "not-the-token" });

		expect(missing.status).toBe(401);
		expect(wrong.status).toBe(401);
		expect(missing.headers.get("cache-control")).toBe("no-store");
		expect(await missing.json()).toEqual({
			success: false,
			error: "Invalid or missing POLICAI_SIGNAL_TOKEN",
			code: "unauthorized",
		});
		expect(getSourceReviewById).not.toHaveBeenCalled();
	});

	it("503s with signal_token_unconfigured when the host token is unset", async () => {
		vi.stubEnv("POLICAI_SIGNAL_TOKEN", "");

		const response = await request();

		expect(response.status).toBe(503);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(await response.json()).toEqual({
			success: false,
			error: "POLICAI_SIGNAL_TOKEN is not configured on the host",
			code: "signal_token_unconfigured",
		});
		expect(getSourceReviewById).not.toHaveBeenCalled();
	});

	it("rate-limits before auth and marks the 429 no-store", async () => {
		const clientIp = "203.0.113.9";
		for (let i = 0; i < 30; i++) {
			const allowed = await request("rev-main", { token: null, clientIp });
			expect(allowed.status).toBe(401);
		}

		const limited = await request("rev-main", { token: null, clientIp });

		expect(limited.status).toBe(429);
		expect(limited.headers.get("cache-control")).toBe("no-store");
		expect(limited.headers.get("retry-after")).toBeTruthy();
		expect(await limited.json()).toEqual({
			error: "Too many requests",
			success: false,
		});
		expect(getSourceReviewById).not.toHaveBeenCalled();
	});

	it("reflects POLICAI_CORS_ORIGIN on the preview response", async () => {
		vi.stubEnv("POLICAI_CORS_ORIGIN", "https://signal.policai.org");

		const response = await request();

		expect(response.status).toBe(200);
		expect(response.headers.get("access-control-allow-origin")).toBe(
			"https://signal.policai.org",
		);
	});
});

describe("OPTIONS /api/signal/reviews/[id]", () => {
	it("advertises the GET-only surface with a cacheable preflight", () => {
		const response = OPTIONS();

		expect(response.status).toBe(204);
		expect(response.headers.get("access-control-allow-origin")).toBe("*");
		expect(response.headers.get("access-control-allow-methods")).toBe(
			"GET, OPTIONS",
		);
		expect(response.headers.get("access-control-allow-headers")).toBe(
			"Authorization, Content-Type",
		);
		expect(response.headers.get("cache-control")).toBe("public, max-age=86400");
	});

	it("reflects POLICAI_CORS_ORIGIN on the preflight response", () => {
		vi.stubEnv("POLICAI_CORS_ORIGIN", "https://signal.policai.org");

		const response = OPTIONS();

		expect(response.headers.get("access-control-allow-origin")).toBe(
			"https://signal.policai.org",
		);
	});
});