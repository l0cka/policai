import { getPolicies } from "@/lib/data-service";
import { buildNetworkData } from "@/lib/network-data";
import {
  checkPublicApiRequest,
  publicApiInternalError,
  publicApiJson,
  publicApiOptions,
} from "@/lib/public-api";

export async function GET(request?: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;
  try {
    const policies = await getPolicies();
    const { nodes, edges } = buildNetworkData(policies);

    return publicApiJson({ nodes, edges, success: true });
  } catch (error) {
    return publicApiInternalError("network", error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
