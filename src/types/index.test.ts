import { describe, expect, it } from "vitest";
import {
	getJurisdictionName,
	getPolicyStatusName,
	getPolicyTypeName,
	isPolicyType,
	isSourceReviewStatus,
	normalizeJurisdiction,
	normalizePolicyType,
} from "./index";

describe("domain type helpers", () => {
	it("recognises and normalises policy types", () => {
		expect(isPolicyType("framework")).toBe(true);
		expect(isPolicyType("unexpected_type")).toBe(false);
		expect(normalizePolicyType("practice_note")).toBe("practice_note");
		expect(normalizePolicyType("unexpected_type")).toBe("guideline");
	});

	it("normalises jurisdiction strings", () => {
		expect(normalizeJurisdiction("act")).toBe("act");
		expect(normalizeJurisdiction("unknown")).toBe("federal");
	});

	it("recognises source review wire values", () => {
		expect(isSourceReviewStatus("pending_review")).toBe(true);
		expect(isSourceReviewStatus("pending")).toBe(false);
	});

	it("recognises lifecycle statuses for stale instruments", () => {
		expect(getPolicyStatusName("superseded")).toBe("Superseded");
		expect(getPolicyStatusName("closed")).toBe("Closed");
	});

	it("returns display names and safe fallbacks", () => {
		expect(getJurisdictionName("federal")).toBe("Federal");
		expect(getJurisdictionName("external")).toBe("external");
		expect(getPolicyTypeName("funding_program")).toBe("Funding Program");
		expect(getPolicyTypeName("custom_type")).toBe("Custom Type");
		expect(getPolicyStatusName("proposed")).toBe("Proposed");
		expect(getPolicyStatusName("archived")).toBe("archived");
	});
});
