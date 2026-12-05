import { OBLIGATION_DOMAINS, OBLIGATION_MODALITIES } from "@/lib/obligations";
import {
  checkPublicApiRequest,
  enumParam,
  publicApiError,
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

  const rawLimit = searchParams.get("limit");
  const limit = rawLimit === null || rawLimit === "" ? 50 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    return publicApiError("Limit must be an integer from 1 to 200.");
  }

  const rawOffset = searchParams.get("offset");
  const offset = rawOffset === null || rawOffset === "" ? 0 : Number(rawOffset);
  if (!Number.isInteger(offset) || offset < 0) {
    return publicApiError("Offset must be an integer of 0 or more.");
  }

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
}

export function OPTIONS() {
  return publicApiOptions();
}
