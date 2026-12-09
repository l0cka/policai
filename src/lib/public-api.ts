import { NextResponse } from "next/server";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

const PUBLIC_CACHE =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=3600";
const PUBLIC_ORIGIN = process.env.POLICAI_CORS_ORIGIN || "*";

function addPublicHeaders(response: NextResponse, cache = PUBLIC_CACHE) {
  response.headers.set("Access-Control-Allow-Origin", PUBLIC_ORIGIN);
  response.headers.set("Cache-Control", cache);
  return response;
}

export async function checkPublicApiRequest(request?: Request) {
  if (!request) return null;
  const limited = await checkRateLimit(request, RATE_LIMITS.publicApi);
  return limited ? addPublicHeaders(limited, "no-store") : null;
}

export function publicApiJson<T>(data: T, init: ResponseInit = {}) {
  const response = NextResponse.json(data, init);
  const cache = response.status >= 400 ? "no-store" : PUBLIC_CACHE;
  return addPublicHeaders(response, cache);
}

export function publicApiError(error: string, status = 400) {
  return publicApiJson({ error, success: false }, { status });
}

export function publicApiInternalError(scope: string, error: unknown) {
  console.error(`[public-api:${scope}]`, error);
  return publicApiError("Internal server error", 500);
}

export function enumParam<T extends string>(
  searchParams: URLSearchParams,
  name: string,
  values: readonly T[],
  shown: readonly T[] = values,
):
  | { value: T | undefined; error?: undefined }
  | { value?: undefined; error: NextResponse } {
  const raw = searchParams.get(name) || undefined;
  const value = values.find((candidate) => candidate === raw);
  if (raw && !value) {
    return {
      error: publicApiError(
        `Invalid ${name}. Allowed values: ${shown.join(", ")}`,
      ),
    };
  }
  return { value };
}

export function enumListParam<T extends string>(
  searchParams: URLSearchParams,
  name: string,
  values: readonly T[],
  label: string = name,
):
  | { value: T[]; error?: undefined }
  | { value?: undefined; error: NextResponse } {
  const raw = searchParams.get(name);
  const tokens =
    raw === null || raw === "" ? [] : raw.split(",").filter(Boolean);
  const value: T[] = [];
  for (const token of tokens) {
    const match = values.find((candidate) => candidate === token);
    if (!match) {
      return {
        error: publicApiError(
          `Invalid ${label}. Allowed values: ${values.join(", ")}`,
        ),
      };
    }
    value.push(match);
  }
  return { value };
}

export function paginationParams(
  searchParams: URLSearchParams,
  defaultLimit: number,
  maxLimit: number,
):
  | { limit: number; offset: number; error?: undefined }
  | { limit?: undefined; offset?: undefined; error: NextResponse } {
  const rawLimit = searchParams.get("limit");
  const limit =
    rawLimit === null || rawLimit === "" ? defaultLimit : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    return {
      error: publicApiError(`Limit must be an integer from 1 to ${maxLimit}.`),
    };
  }
  const rawOffset = searchParams.get("offset");
  const offset = rawOffset === null || rawOffset === "" ? 0 : Number(rawOffset);
  if (!Number.isInteger(offset) || offset < 0) {
    return {
      error: publicApiError("Offset must be an integer of 0 or more."),
    };
  }
  return { limit, offset };
}

export function publicApiText(
  body: string,
  contentType: string,
  headers: Record<string, string> = {},
) {
  const response = new NextResponse(body, {
    headers: { "Content-Type": contentType, ...headers },
  });
  return addPublicHeaders(response);
}

export function publicApiOptions() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": PUBLIC_ORIGIN,
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
