import { getDevelopments } from "@/lib/data-service";
import {
  checkPublicApiRequest,
  enumParam,
  paginationParams,
  publicApiError,
  publicApiInternalError,
  publicApiJson,
  publicApiOptions,
} from "@/lib/public-api";
import { parseSourceUrl } from "@/lib/source-url";
import { JURISDICTIONS } from "@/types";

const PUBLIC_DEVELOPMENT_STATUSES = ["detected", "promoted"] as const;

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  try {
    const { searchParams } = parseSourceUrl(request.url);
    const search = searchParams.get("search")?.trim() || undefined;
    const since = searchParams.get("since") || undefined;
    const jurisdiction = enumParam(searchParams, "jurisdiction", JURISDICTIONS);
    if (jurisdiction.error) return jurisdiction.error;
    const status = enumParam(searchParams, "status", PUBLIC_DEVELOPMENT_STATUSES);
    if (status.error) return status.error;
    if (search && search.length > 200) {
      return publicApiError("Search must be 200 characters or fewer.");
    }
    if (since && Number.isNaN(Date.parse(since))) {
      return publicApiError(
        "Invalid since value. Use an ISO 8601 date or timestamp.",
      );
    }
    const pagination = paginationParams(searchParams, 50, 100);
    if (pagination.error) return pagination.error;
    const { limit, offset } = pagination;

    const developments = await getDevelopments({
      jurisdiction: jurisdiction.value,
      status: status.value,
      search,
      since,
    });
    return publicApiJson({
      data: developments.slice(offset, offset + limit),
      total: developments.length,
      success: true,
    });
  } catch (error) {
    return publicApiInternalError("developments", error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
