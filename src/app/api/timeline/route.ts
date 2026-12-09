import { getTimelineEvents } from "@/lib/data-service";
import {
  checkPublicApiRequest,
  enumParam,
  publicApiInternalError,
  publicApiJson,
  publicApiOptions,
} from "@/lib/public-api";
import { parseSourceUrl } from "@/lib/source-url";
import { JURISDICTIONS } from "@/types";

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  try {
    const { searchParams } = parseSourceUrl(request.url);
    const jurisdiction = enumParam(searchParams, "jurisdiction", JURISDICTIONS);
    if (jurisdiction.error) return jurisdiction.error;

    const events = await getTimelineEvents(
      { jurisdiction: jurisdiction.value },
      { scope: "policy-register" },
    );
    return publicApiJson({ data: events, total: events.length, success: true });
  } catch (error) {
    return publicApiInternalError("timeline", error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
