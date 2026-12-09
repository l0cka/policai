/* @vitest-environment node */

import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as agencies } from "@/app/api/agencies/route";
import { GET as courtRequirements } from "@/app/api/court-requirements/route";
import { GET as developments } from "@/app/api/developments/route";
import { GET as legislation } from "@/app/api/legislation/route";
import { GET as policies } from "@/app/api/policies/route";
import { GET as timeline } from "@/app/api/timeline/route";
import {
  enumListParam,
  enumParam,
  paginationParams,
  publicApiInternalError,
} from "@/lib/public-api";

const JURISDICTION_MESSAGE =
  "Invalid jurisdiction. Allowed values: federal, nsw, vic, qld, wa, sa, tas, act, nt";

type Get = (request: Request) => Promise<Response>;

const routes: Record<string, Get> = {
  agencies,
  "court-requirements": courtRequirements,
  developments,
  legislation,
  policies,
  timeline,
};

const rejected: [string, string, string][] = [
  ["agencies", "jurisdiction=nz", JURISDICTION_MESSAGE],
  ["developments", "jurisdiction=nz", JURISDICTION_MESSAGE],
  [
    "developments",
    "status=dismissed",
    "Invalid status. Allowed values: detected, promoted",
  ],
  ["legislation", "jurisdiction=nz", JURISDICTION_MESSAGE],
  [
    "legislation",
    "stage=assented",
    "Invalid stage. Allowed values: before_parliament, made, in_force, ended",
  ],
  ["policies", "jurisdiction=nz", JURISDICTION_MESSAGE],
  [
    "policies",
    "type=treaty",
    "Invalid type. Allowed values: legislation, regulation, guideline, framework, standard, practice_note, policy, tool, funding_program",
  ],
  [
    "policies",
    "status=draft",
    "Invalid status. Allowed values: proposed, active, amended, superseded, closed, repealed",
  ],
  ["timeline", "jurisdiction=nz", JURISDICTION_MESSAGE],
  ["court-requirements", "jurisdiction=nz", JURISDICTION_MESSAGE],
  [
    "court-requirements",
    "modality=shall",
    "Invalid modality. Allowed values: must, must_not, should, should_not, may, will",
  ],
  [
    "policies",
    "jurisdiction=nz&type=treaty&status=draft",
    JURISDICTION_MESSAGE,
  ],
  [
    "policies",
    "type=treaty&status=draft",
    "Invalid type. Allowed values: legislation, regulation, guideline, framework, standard, practice_note, policy, tool, funding_program",
  ],
];

describe("public API enum query parameters", () => {
  it.each(rejected)(
    "/api/%s rejects ?%s with a 400 that lists the allowed values",
    async (route, query, message) => {
      const response = await routes[route](
        new Request(`https://example.com/api/${route}?${query}`),
      );

      expect(response.status).toBe(400);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      await expect(response.json()).resolves.toEqual({
        error: message,
        success: false,
      });
    },
  );

  it("answers a trashed status filter on /api/policies with 404, not the allowed list", async () => {
    const response = await policies(
      new Request(
        "https://example.com/api/policies?status=trashed&type=treaty",
      ),
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Not found",
      success: false,
    });
  });
});

describe("enumParam", () => {
  const colours = ["red", "green", "hidden"] as const;

  it.each([
    ["colour=green", "green"],
    ["colour=", undefined],
    ["other=green", undefined],
  ])("reads ?%s as %s", (query, value) => {
    expect(enumParam(new URLSearchParams(query), "colour", colours)).toEqual({
      value,
    });
  });

  it("rejects a value outside the list with a 400 naming the parameter and every value", async () => {
    const { error, value } = enumParam(
      new URLSearchParams("colour=Green"),
      "colour",
      colours,
    );

    expect(value).toBeUndefined();
    expect(error?.status).toBe(400);
    await expect(error?.json()).resolves.toEqual({
      error: "Invalid colour. Allowed values: red, green, hidden",
      success: false,
    });
  });

  it("accepts a value it does not list when given a shorter list to show", async () => {
    const shown = colours.slice(0, -1);

    expect(
      enumParam(new URLSearchParams("colour=hidden"), "colour", colours, shown),
    ).toEqual({ value: "hidden" });
    await expect(
      enumParam(
        new URLSearchParams("colour=blue"),
        "colour",
        colours,
        shown,
      ).error?.json(),
    ).resolves.toEqual({
      error: "Invalid colour. Allowed values: red, green",
      success: false,
    });
  });
});

describe("enumListParam", () => {
  const colours = ["red", "green", "hidden"] as const;

  it("reads a comma-separated list as every matching value", () => {
    expect(
      enumListParam(new URLSearchParams("colour=red,hidden"), "colour", colours),
    ).toEqual({ value: ["red", "hidden"] });
  });

  it.each(["", "other=red"])("reads ?%s as an empty list", (query) => {
    expect(enumListParam(new URLSearchParams(query), "colour", colours)).toEqual(
      { value: [] },
    );
  });

  it("rejects a token outside the list with a 400 naming the label and every value without echoing the token", async () => {
    const { error, value } = enumListParam(
      new URLSearchParams("colour=red,blue"),
      "colour",
      colours,
    );

    expect(value).toBeUndefined();
    expect(error?.status).toBe(400);
    await expect(error?.json()).resolves.toEqual({
      error: "Invalid colour. Allowed values: red, green, hidden",
      success: false,
    });
  });

  it("names a custom label instead of the parameter", async () => {
    const { error } = enumListParam(
      new URLSearchParams("colour=blue"),
      "colour",
      colours,
      "favourite colour",
    );

    await expect(error?.json()).resolves.toEqual({
      error: "Invalid favourite colour. Allowed values: red, green, hidden",
      success: false,
    });
  });
});

describe("publicApiInternalError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns a no-store 500 with the shared error envelope", async () => {
    const error = new Error("corpus unavailable");
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = publicApiInternalError("policies", error);

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Internal server error",
      success: false,
    });
  });

  it("logs the scope and the underlying error server-side only", () => {
    const error = new Error("corpus unavailable");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    publicApiInternalError("timeline", error);

    expect(consoleError).toHaveBeenCalledWith("[public-api:timeline]", error);
  });
});

describe("paginationParams", () => {
  it.each([
    ["", 50, 0],
    ["limit=&offset=", 50, 0],
    ["limit=20&offset=6", 20, 6],
    ["limit=1&offset=0", 1, 0],
  ])("reads ?%s as limit %i and offset %i", (query, limit, offset) => {
    expect(paginationParams(new URLSearchParams(query), 50, 100)).toEqual({
      limit,
      offset,
    });
  });

  it.each([
    ["limit=0", "Limit must be an integer from 1 to 100."],
    ["limit=101", "Limit must be an integer from 1 to 100."],
    ["limit=2.5", "Limit must be an integer from 1 to 100."],
    ["limit=many", "Limit must be an integer from 1 to 100."],
    ["offset=-1", "Offset must be an integer of 0 or more."],
    ["offset=1.5", "Offset must be an integer of 0 or more."],
    ["offset=abc", "Offset must be an integer of 0 or more."],
  ])("rejects ?%s with the shared pagination 400 wording", async (query, message) => {
    const { error, limit, offset } = paginationParams(
      new URLSearchParams(query),
      50,
      100,
    );

    expect(limit).toBeUndefined();
    expect(offset).toBeUndefined();
    expect(error?.status).toBe(400);
    await expect(error?.json()).resolves.toEqual({
      error: message,
      success: false,
    });
  });

  it("names the route's own maximum in the limit message", async () => {
    const { error } = paginationParams(new URLSearchParams("limit=201"), 50, 200);

    await expect(error?.json()).resolves.toEqual({
      error: "Limit must be an integer from 1 to 200.",
      success: false,
    });
  });
});
