import { getPolicyById } from "@/lib/data-service";
import { buildPolicyMarkdown } from "@/lib/policy-markdown";
import {
  checkPublicApiRequest,
  publicApiError,
  publicApiInternalError,
  publicApiOptions,
  publicApiText,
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

    return publicApiText(
      buildPolicyMarkdown(policy),
      "text/markdown; charset=utf-8",
      { "Content-Disposition": `inline; filename="${policy.id.replace(/[^a-z0-9-]/gi, "_")}.md"` },
    );
  } catch (error) {
    return publicApiInternalError("policies/[id]/markdown", error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
