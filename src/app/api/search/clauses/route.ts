import { NextResponse } from 'next/server';
import { searchPolicyClauses } from '@/lib/chunks/search';
import { CLAUSE_KINDS, type ClauseKind } from '@/lib/chunks/types';
import {
  checkPublicApiRequest,
  enumParam,
  paginationParams,
  publicApiError,
  publicApiInternalError,
  publicApiJson,
} from '@/lib/public-api';
import { LEGAL_FORCES } from '@/lib/rule-finder/scope';
import { parseSourceUrl } from '@/lib/source-url';
import { JURISDICTIONS, POLICY_TYPES } from '@/types';

const LEGAL_FORCE_KEYS = LEGAL_FORCES.map(({ key }) => key);
const PRIVATE_NO_STORE = 'private, no-store';

function validateEnumValue<T extends string>(
  raw: unknown,
  name: string,
  values: readonly T[],
): { value: T | undefined; error?: undefined } | { value?: undefined; error: NextResponse } {
  if (raw === undefined || raw === null || raw === '') {
    return { value: undefined };
  }
  if (typeof raw !== 'string') {
    return { error: publicApiError(`Invalid ${name}. Allowed values: ${values.join(', ')}`) };
  }
  const value = values.find((candidate) => candidate === raw);
  if (!value) {
    return { error: publicApiError(`Invalid ${name}. Allowed values: ${values.join(', ')}`) };
  }
  return { value };
}

function parsePolicyIdsList(
  raw: unknown,
): { value: string[] | undefined; error?: undefined } | { value?: undefined; error: NextResponse } {
  if (raw === undefined || raw === null || raw === '') {
    return { value: undefined };
  }
  let items: string[];
  if (Array.isArray(raw)) {
    if (raw.some((item) => typeof item !== 'string')) {
      return { error: publicApiError('policyIds must be an array of strings.') };
    }
    items = raw.map((item) => item.trim()).filter(Boolean);
  } else if (typeof raw === 'string') {
    items = raw
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  } else {
    return { error: publicApiError('policyIds must be a comma-separated string or array.') };
  }
  const parsedIds = Array.from(new Set(items));
  if (parsedIds.length > 120) {
    return { error: publicApiError('policyIds may list at most 120 policy IDs.') };
  }
  if (parsedIds.some((id) => id.length > 200)) {
    return { error: publicApiError('Each policyId must be 200 characters or fewer.') };
  }
  return { value: parsedIds.length > 0 ? parsedIds : undefined };
}

function parseLimit(
  raw: unknown,
): { value: number; error?: undefined } | { value?: undefined; error: NextResponse } {
  if (raw === undefined || raw === null || raw === '') {
    return { value: 12 };
  }
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) {
    return { error: publicApiError('limit must be an integer between 1 and 30.') };
  }
  return { value: parsed };
}

function withPrivateNoStore(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', PRIVATE_NO_STORE);
  return response;
}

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

  const legalForce = enumParam(searchParams, 'legalForce', LEGAL_FORCE_KEYS);
  if (legalForce.error) return legalForce.error;

  const clauseKind = enumParam(searchParams, 'clauseKind', CLAUSE_KINDS);
  if (clauseKind.error) return clauseKind.error;

  const policyId = searchParams.get('policyId')?.trim() || undefined;
  if (policyId && policyId.length > 200) {
    return publicApiError('policyId must be 200 characters or fewer.');
  }

  const policyIds = parsePolicyIdsList(searchParams.get('policyIds'));
  if (policyIds.error) return policyIds.error;

  const pagination = paginationParams(searchParams, 12, 30);
  if (pagination.error) return pagination.error;
  const { limit, offset } = pagination;

  try {
    const outcome = await searchPolicyClauses({
      q,
      jurisdiction: jurisdiction.value,
      policyType: policyType.value,
      legalForce: legalForce.value,
      clauseKind: clauseKind.value as ClauseKind | undefined,
      policyId,
      policyIds: policyIds.value,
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
    return publicApiInternalError('search/clauses', error);
  }
}

export async function POST(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return withPrivateNoStore(limited);

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return withPrivateNoStore(publicApiError('Invalid JSON request body.'));
  }
  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return withPrivateNoStore(publicApiError('Invalid JSON request body.'));
  }

  const body = parsedBody as Record<string, unknown>;
  const rawQuery = typeof body.q === 'string' ? body.q : typeof body.query === 'string' ? body.query : '';
  const q = rawQuery.trim();
  if (!q) {
    return withPrivateNoStore(publicApiError('Query parameter "q" is required.'));
  }
  if (q.length > 300) {
    return withPrivateNoStore(publicApiError('Query must be 300 characters or fewer.'));
  }

  const jurisdiction = validateEnumValue(body.jurisdiction, 'jurisdiction', JURISDICTIONS);
  if (jurisdiction.error) return withPrivateNoStore(jurisdiction.error);

  const policyType = validateEnumValue(body.type, 'type', POLICY_TYPES);
  if (policyType.error) return withPrivateNoStore(policyType.error);

  const legalForce = validateEnumValue(body.legalForce, 'legalForce', LEGAL_FORCE_KEYS);
  if (legalForce.error) return withPrivateNoStore(legalForce.error);

  const clauseKind = validateEnumValue(body.clauseKind, 'clauseKind', CLAUSE_KINDS);
  if (clauseKind.error) return withPrivateNoStore(clauseKind.error);

  if (body.policyId !== undefined && body.policyId !== null && typeof body.policyId !== 'string') {
    return withPrivateNoStore(publicApiError('policyId must be a string.'));
  }
  const policyId = typeof body.policyId === 'string' ? body.policyId.trim() || undefined : undefined;
  if (policyId && policyId.length > 200) {
    return withPrivateNoStore(publicApiError('policyId must be 200 characters or fewer.'));
  }

  const policyIds = parsePolicyIdsList(body.policyIds);
  if (policyIds.error) return withPrivateNoStore(policyIds.error);

  const limit = parseLimit(body.limit);
  if (limit.error) return withPrivateNoStore(limit.error);

  try {
    const outcome = await searchPolicyClauses({
      q,
      jurisdiction: jurisdiction.value,
      policyType: policyType.value,
      legalForce: legalForce.value,
      clauseKind: clauseKind.value as ClauseKind | undefined,
      policyId,
      policyIds: policyIds.value,
      limit: limit.value,
    });
    return withPrivateNoStore(
      publicApiJson({
        success: true,
        mode: outcome.mode,
        total: outcome.total,
        data: outcome.results,
      }),
    );
  } catch (error) {
    console.error('Error searching policy clauses:', error);
    return withPrivateNoStore(publicApiError('Clause search failed', 500));
  }
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': process.env.POLICAI_CORS_ORIGIN || '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
