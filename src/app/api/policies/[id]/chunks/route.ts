import {
  formatChunkBundleAsJsonl,
  formatChunkBundleAsMarkdown,
  getChunkReuseOverrides,
  getPublicPolicyChunkBundle,
} from '@/lib/chunks/store';
import { getPublicCourtRequirements } from '@/lib/court-requirements';
import {
  getPolicyById,
  getRuleScopes,
  getSiteReuse,
} from '@/lib/data-service';
import {
  checkPublicApiRequest,
  publicApiError,
  publicApiJson,
  publicApiOptions,
  publicApiText,
} from '@/lib/public-api';
import { parseSourceUrl } from '@/lib/source-url';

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
      return publicApiError('Policy not found', 404);
    }

    const [courtRequirements, ruleScopes, siteReuse, overrides] =
      await Promise.all([
        policy.type === 'practice_note'
          ? getPublicCourtRequirements({ policyId: id })
          : Promise.resolve([]),
        getRuleScopes(),
        getSiteReuse(),
        getChunkReuseOverrides(),
      ]);

    const bundle = await getPublicPolicyChunkBundle({
      policy,
      courtRequirements,
      ruleScope: ruleScopes.find((scope) => scope.policyId === policy.id),
      siteReuse,
      overrides,
    });

    const { searchParams } = parseSourceUrl(request.url);
    const formatParam = searchParams.get('format')?.toLowerCase();
    const accept = request.headers.get('accept')?.toLowerCase() ?? '';
    const format =
      formatParam ||
      (accept.includes('application/x-ndjson')
        ? 'jsonl'
        : accept.includes('text/markdown')
          ? 'md'
          : 'json');

    const safeSlug = policy.id.replace(/[^a-z0-9-]/gi, '_');
    if (format === 'jsonl' || format === 'ndjson') {
      return publicApiText(
        formatChunkBundleAsJsonl(bundle),
        'application/x-ndjson; charset=utf-8',
        { 'Content-Disposition': `inline; filename="${safeSlug}-chunks.jsonl"` },
      );
    }
    if (format === 'md' || format === 'markdown') {
      return publicApiText(
        formatChunkBundleAsMarkdown(bundle),
        'text/markdown; charset=utf-8',
        { 'Content-Disposition': `inline; filename="${safeSlug}-chunks.md"` },
      );
    }
    if (format !== 'json') {
      return publicApiError('Unsupported format; use json, jsonl, or md.');
    }

    return publicApiJson({
      success: true,
      data: bundle,
    });
  } catch (error) {
    console.error('Error serving policy chunks:', error);
    return publicApiError('Failed to read policy chunks', 500);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
