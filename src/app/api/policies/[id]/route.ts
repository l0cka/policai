import { getPolicyById } from "@/lib/data-service";
import {
  checkPublicApiRequest,
  publicApiError,
  publicApiInternalError,
  publicApiJson,
  publicApiOptions,
} from "@/lib/public-api";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  try {
    const { id } = await params;
    const policy = await getPolicyById(id);

    if (!policy) {
      return publicApiError("Policy not found", 404);
    }

    return publicApiJson({
      data: policy,
      success: true,
    });
  } catch (error) {
    return publicApiInternalError("policies/[id]", error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
