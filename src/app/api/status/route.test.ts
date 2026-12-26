/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
	getCollectionMeta,
	getDevelopments,
	getPolicies,
	getSourceCheckTimes,
	getSourceMonitoring,
} = vi.hoisted(() => ({
	getCollectionMeta: vi.fn(),
	getDevelopments: vi.fn(),
	getPolicies: vi.fn(),
	getSourceCheckTimes: vi.fn(),
	getSourceMonitoring: vi.fn(),
}));

vi.mock("@/lib/data-service", () => ({
	getCollectionMeta,
	getDevelopments,
	getPolicies,
	getSourceCheckTimes,
	getSourceMonitoring,
}));

import { buildPolicy } from "@/test/factories";
import { WATCH_SOURCES } from "@/lib/pipeline/sources";
import { GET } from "./route";

const AUTOMATIC_SOURCE_COUNT = WATCH_SOURCES.filter(
	(source) => source.enabled && source.automation === "automatic",
).length;
const MANUAL_SOURCE_COUNT = WATCH_SOURCES.filter(
	(source) => source.enabled && source.automation !== "automatic",
).length;

describe("/api/status", () => {
	beforeEach(() => {
		getCollectionMeta.mockReset();
		getDevelopments.mockReset();
		getSourceMonitoring.mockReset();
		getSourceMonitoring.mockResolvedValue({ manualReviews: [] });
		getSourceCheckTimes.mockReset();
		getSourceCheckTimes.mockResolvedValue({});
		getPolicies.mockReset();
		getPolicies.mockResolvedValue([]);
	});

	it("returns null freshness data before the collector has ever run", async () => {
		getCollectionMeta.mockResolvedValue({
			lastCollectedAt: null,
			lastHealthyAt: null,
			lastUsableAt: null,
			lastReviewedAt: null,
			collector: {
				runCount: 0,
				lastRunSources: [],
				lastRunErrors: [],
				health: "failed",
				dueSourceCount: 0,
				successfulSourceCount: 0,
				failedSourceCount: 0,
				skippedSourceCount: 0,
				successRate: 0,
				automaticSourceCount: 13,
				manualSourceCount: 14,
				sourceResults: [],
			},
		});
		getDevelopments.mockResolvedValue([]);

		const response = await GET();

		await expect(response.json()).resolves.toEqual({
			lastCollectedAt: null,
			lastHealthyAt: null,
			lastUsableAt: null,
			lastReviewedAt: null,
			collection: {
				health: "failed",
				dueSourceCount: 0,
				successfulSourceCount: 0,
				failedSourceCount: 0,
				successRate: 0,
				automaticSourceCount: 13,
				manualSourceCount: 14,
				manualCurrentCount: 0,
				manualUnavailableCount: 0,
				overdueSourceCount: MANUAL_SOURCE_COUNT,
				neverCheckedSourceCount: AUTOMATIC_SOURCE_COUNT,
			},
			records: {
				publicCount: 0,
				overdueReviewCount: 0,
				oldestReviewAgeDays: null,
				completeCount: 0,
				missingExpectedFields: {
					agencies: 0,
					tags: 0,
					primaryDateSource: 0,
					reviewStamp: 0,
				},
			},
			latestDevelopment: null,
			success: true,
		});
	});

	it("returns collection freshness and the latest development", async () => {
		getCollectionMeta.mockResolvedValue({
			lastCollectedAt: "2026-07-10T05:30:00.000Z",
			lastHealthyAt: "2026-07-10T05:30:00.000Z",
			lastUsableAt: "2026-07-10T05:30:00.000Z",
			lastReviewedAt: "2026-07-01T00:00:00.000Z",
			collector: {
				runCount: 4,
				lastRunSources: ["dta-ai-policy"],
				lastRunErrors: [],
				health: "healthy",
				dueSourceCount: 1,
				successfulSourceCount: 1,
				failedSourceCount: 0,
				skippedSourceCount: 0,
				successRate: 1,
				automaticSourceCount: 13,
				manualSourceCount: 14,
				sourceResults: [],
			},
		});
		getDevelopments.mockResolvedValue([
			{
				id: "dev-1",
				title: "New OAIC guidance on AI and privacy",
				url: "https://www.oaic.gov.au/example",
				sourceId: "oaic-ai-guidance",
				sourceName: "OAIC AI Guidance",
				jurisdiction: "federal",
				detectedAt: "2026-07-10T05:30:00.000Z",
				relevanceScore: 0.9,
				classification: "ai",
				assessment: {
					method: "ai",
					assessedAt: "2026-07-10T05:30:00.000Z",
					promptVersion: "test-v1",
				},
				verification: {
					status: "needs_review",
					source: { url: "https://www.oaic.gov.au/example" },
				},
				status: "detected",
			},
		]);

		const response = await GET();

		await expect(response.json()).resolves.toEqual({
			lastCollectedAt: "2026-07-10T05:30:00.000Z",
			lastHealthyAt: "2026-07-10T05:30:00.000Z",
			lastUsableAt: "2026-07-10T05:30:00.000Z",
			lastReviewedAt: "2026-07-01T00:00:00.000Z",
			collection: {
				health: "healthy",
				dueSourceCount: 1,
				successfulSourceCount: 1,
				failedSourceCount: 0,
				successRate: 1,
				automaticSourceCount: 13,
				manualSourceCount: 14,
				manualCurrentCount: 0,
				manualUnavailableCount: 0,
				overdueSourceCount: MANUAL_SOURCE_COUNT,
				neverCheckedSourceCount: AUTOMATIC_SOURCE_COUNT,
			},
			records: {
				publicCount: 0,
				overdueReviewCount: 0,
				oldestReviewAgeDays: null,
				completeCount: 0,
				missingExpectedFields: {
					agencies: 0,
					tags: 0,
					primaryDateSource: 0,
					reviewStamp: 0,
				},
			},
			latestDevelopment: {
				id: "dev-1",
				title: "New OAIC guidance on AI and privacy",
				url: "https://www.oaic.gov.au/example",
				detectedAt: "2026-07-10T05:30:00.000Z",
				verificationStatus: "needs_review",
			},
			success: true,
		});

		expect(getDevelopments).toHaveBeenCalledWith({ limit: 1, orderBy: "detected" });
	});

	it("returns a no-store 500 when collection metadata cannot be read", async () => {
		getCollectionMeta.mockRejectedValue(new Error("meta unavailable"));

		const response = await GET();

		expect(response.status).toBe(500);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		await expect(response.json()).resolves.toEqual({
			error: "Internal server error",
			success: false,
		});
	});

	it("counts an automatic source with a stale completed check as overdue", async () => {
		getCollectionMeta.mockResolvedValue({
			lastCollectedAt: null,
			lastHealthyAt: null,
			lastUsableAt: null,
			lastReviewedAt: null,
			collector: {
				runCount: 0,
				lastRunSources: [],
				lastRunErrors: [],
				health: "healthy",
				dueSourceCount: 0,
				successfulSourceCount: 0,
				failedSourceCount: 0,
				skippedSourceCount: 0,
				successRate: 1,
				automaticSourceCount: 0,
				manualSourceCount: 0,
				sourceResults: [],
			},
		});
		getDevelopments.mockResolvedValue([]);
		getSourceCheckTimes.mockResolvedValue({
			"nsw-digital-ai": "2000-01-01T00:00:00.000Z",
		});

		const body = await (await GET()).json();

		expect(body.collection.overdueSourceCount).toBe(MANUAL_SOURCE_COUNT + 1);
		expect(body.collection.neverCheckedSourceCount).toBe(
			AUTOMATIC_SOURCE_COUNT - 1,
		);
	});

	it("reports public records past their re-verification limit without failing", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-10-20T00:00:00.000Z"));
		try {
			getCollectionMeta.mockResolvedValue({
				lastCollectedAt: null,
				lastHealthyAt: null,
				lastUsableAt: null,
				lastReviewedAt: null,
				collector: {
					runCount: 0,
					lastRunSources: [],
					lastRunErrors: [],
					health: "healthy",
					dueSourceCount: 0,
					successfulSourceCount: 0,
					failedSourceCount: 0,
					skippedSourceCount: 0,
					successRate: 1,
					automaticSourceCount: 0,
					manualSourceCount: 0,
					sourceResults: [],
				},
			});
			getDevelopments.mockResolvedValue([]);
			const old = buildPolicy({ id: "old" });
			old.verification.checkedAt = "2026-07-01T00:00:00.000Z";
			const recent = buildPolicy({ id: "recent" });
			recent.verification.checkedAt = "2026-09-01T00:00:00.000Z";
			getPolicies.mockResolvedValue([old, recent]);

			const response = await GET();
			const body = await response.json();

			expect(response.status).toBe(200);
			expect(body.records).toEqual({
				publicCount: 2,
				overdueReviewCount: 1,
				oldestReviewAgeDays: 111,
				completeCount: 0,
				missingExpectedFields: {
					agencies: 0,
					tags: 0,
					primaryDateSource: 0,
					reviewStamp: 2,
				},
			});
		} finally {
			vi.useRealTimers();
		}
	});
});
