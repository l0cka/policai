import { getAgencies, getCommonwealthAgencies } from "@/lib/data-service";
import {
  checkPublicApiRequest,
  enumParam,
  publicApiError,
  publicApiJson,
  publicApiOptions,
} from "@/lib/public-api";
import { parseSourceUrl } from "@/lib/source-url";
import { AGENCY_LEVELS, JURISDICTIONS } from "@/types";

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  const { searchParams } = parseSourceUrl(request.url);
  const level = enumParam(searchParams, "level", AGENCY_LEVELS);
  if (level.error) return level.error;
  const jurisdiction = enumParam(searchParams, "jurisdiction", JURISDICTIONS);
  if (jurisdiction.error) return jurisdiction.error;
  const commonwealth = enumParam(
    searchParams,
    "commonwealth",
    ["true", "false"] as const,
  );
  if (commonwealth.error) return commonwealth.error;

  if (commonwealth.value === "true") {
    if (level.value || jurisdiction.value) {
      return publicApiError(
        "commonwealth=true cannot be combined with level or jurisdiction.",
      );
    }
    const agencies = await getCommonwealthAgencies();
    return publicApiJson({
      data: agencies,
      total: agencies.length,
      success: true,
    });
  }

  const agencies = await getAgencies({
    level: level.value,
    jurisdiction: jurisdiction.value,
  });
  return publicApiJson({
    data: agencies,
    total: agencies.length,
    success: true,
  });
}

export function OPTIONS() {
  return publicApiOptions();
}
