import { searchPolicyClauses } from '@/lib/chunks/search';
import { CLAUSE_KINDS, type ClauseKind } from '@/lib/chunks/types';
import {
  checkPublicApiRequest,
  enumParam,
  publicApiError,
  publicApiJson,
  publicApiOptions,
} from '@/lib/public-api';
import { LEGAL_FORCES } from '@/lib/rule-finder/scope';
import { parseSourceUrl } from '@/lib/source-url';
import { JURISDICTIONS, POLICY_TYPES } from '@/types';

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  const { searchParams } = parseSourceUrl(request.url);
  const q = (searchParams.get('q') ?? searchParams.get('query') ?? '').trim();
  if (!q) {
    return publicApiError('Query parameter "q" is required.');
  }
  if (q.length > 300) {
    return publicApiError('Query must be 300 characters or fewer.');
  }

  const jurisdiction = enumParam(searchParams, 'jurisdiction', JURISDICTIONS);
  if (jurisdiction.error) return jurisdiction.error;

  const policyType = enumParam(searchParams, 'type', POLICY_TYPES);
  if (policyType.error) return policyType.error;

  const legalForceKeys = LEGAL_FORCES.map(({ key }) => key);
  const legalForce = enumParam(searchParams, 'legalForce', legalForceKeys);
  if (legalForce.error) return legalForce.error;

  const clauseKind = enumParam(searchParams, 'clauseKind', CLAUSE_KINDS);
  if (clauseKind.error) return clauseKind.error;

  const policyId = searchParams.get('policyId')?.trim() || undefined;
  if (policyId && policyId.length > 200) {
    return publicApiError('policyId must be 200 characters or fewer.');
  }

  const rawPolicyIds = searchParams.get('policyIds');
  let policyIds: string[] | undefined;
  if (rawPolicyIds !== null && rawPolicyIds.trim() !== '') {
    const parsedIds = Array.from(
      new Set(
        rawPolicyIds
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    );
    if (parsedIds.length > 120) {
      return publicApiError('policyIds may list at most 120 policy IDs.');
    }
    if (parsedIds.some((id) => id.length > 200)) {
      return publicApiError('Each policyId must be 200 characters or fewer.');
    }
    if (parsedIds.length > 0) {
      policyIds = parsedIds;
    }
  }

  const rawLimit = searchParams.get('limit');
  let limit = 12;
  if (rawLimit !== null && rawLimit !== '') {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) {
      return publicApiError('limit must be an integer between 1 and 30.');
    }
    limit = parsed;
  }

  const rawOffset = searchParams.get('offset');
  let offset = 0;
  if (rawOffset !== null && rawOffset !== '') {
    const parsed = Number(rawOffset);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return publicApiError('offset must be an integer of 0 or more.');
    }
    offset = parsed;
  }

  try {
    const outcome = await searchPolicyClauses({
      q,
      jurisdiction: jurisdiction.value,
      policyType: policyType.value,
      legalForce: legalForce.value,
      clauseKind: clauseKind.value as ClauseKind | undefined,
      policyId,
      policyIds,
      limit,
      offset,
    });
    return publicApiJson({
      success: true,
      mode: outcome.mode,
      total: outcome.total,
      data: outcome.results,
    });
  } catch (error) {
    console.error('Error searching policy clauses:', error);
    return publicApiError('Clause search failed', 500);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
