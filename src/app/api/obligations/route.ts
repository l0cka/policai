import { OBLIGATION_DOMAINS, OBLIGATION_MODALITIES } from "@/lib/obligations";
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
import {
  getPublicObligations,
  PUBLIC_OBLIGATION_STATUSES,
} from "@/mcp/public-obligations";
import { JURISDICTIONS } from "@/types";

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  try {
    const { searchParams } = parseSourceUrl(request.url);
    const policyId = searchParams.get("policyId")?.trim() || undefined;
    const q =
      (searchParams.get("q") ?? searchParams.get("search") ?? "").trim() ||
      undefined;

    const domain = enumParam(searchParams, "domain", OBLIGATION_DOMAINS);
    if (domain.error) return domain.error;

    const jurisdiction = enumParam(searchParams, "jurisdiction", JURISDICTIONS);
    if (jurisdiction.error) return jurisdiction.error;

    const modality = enumParam(searchParams, "modality", OBLIGATION_MODALITIES);
    if (modality.error) return modality.error;

    const status = enumParam(searchParams, "status", PUBLIC_OBLIGATION_STATUSES);
    if (status.error) return status.error;

    if (
      [policyId, q].some((value) => value !== undefined && value.length > 200)
    ) {
      return publicApiError("Filters must be 200 characters or fewer.");
    }

    const pagination = paginationParams(searchParams, 50, 200);
    if (pagination.error) return pagination.error;
    const { limit, offset } = pagination;

    const obligations = await getPublicObligations({
      domain: domain.value,
      jurisdiction: jurisdiction.value,
      policyId,
      modality: modality.value,
      status: status.value,
      q,
    });

    return publicApiJson({
      data: obligations.slice(offset, offset + limit),
      total: obligations.length,
      success: true,
    });
  } catch (error) {
    return publicApiInternalError("obligations", error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
