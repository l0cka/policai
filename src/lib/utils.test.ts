import { describe, it, expect } from "vitest";
import { cleanHtmlContent, cn } from "./utils";

describe("cn", () => {
	it("merges class names", () => {
		expect(cn("foo", "bar")).toBe("foo bar");
	});

	it("handles conditional classes", () => {
		expect(cn("base", false && "hidden", "visible")).toBe("base visible");
	});

	it("deduplicates tailwind classes", () => {
		expect(cn("p-4", "p-2")).toBe("p-2");
	});
});

describe("cleanHtmlContent", () => {
	it("strips HTML tags", () => {
		expect(cleanHtmlContent("<p>Hello <b>world</b></p>")).toBe("Hello world");
	});

	it("removes script tags and content", () => {
		expect(cleanHtmlContent('<p>text</p><script>alert("xss")</script>')).toBe(
			"text",
		);
	});

	it("removes style tags and content", () => {
		expect(cleanHtmlContent("<style>.a{color:red}</style><p>text</p>")).toBe(
			"text",
		);
	});

	it("collapses whitespace", () => {
		expect(cleanHtmlContent("<p>  hello   world  </p>")).toBe("hello world");
	});

	it("handles empty string", () => {
		expect(cleanHtmlContent("")).toBe("");
	});
});
