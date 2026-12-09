import { NextResponse } from 'next/server';
import { listOrgDriftEvents } from '@/lib/agent-mcp';
import { errorResponse } from '@/lib/api';
import {
  authenticateBearerRequest,
  checkAuditApiRateLimit,
  recordApiUsageEvent,
} from '@/lib/api-keys';
import { withDb } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';
import { isUuid } from '@/lib/workspace';

export async function GET(request: Request) {
  try {
    const auth = await authenticateBearerRequest(request, 'read:drift', {
      metric: 'mcp_call',
    });

    const limited = await checkAuditApiRateLimit(request, auth.orgId);
    if (limited) return limited;

    const url = new URL(request.url);
    const assessmentId = url.searchParams.get('assessmentId')?.trim() || undefined;
    if (assessmentId && !isUuid(assessmentId)) {
      throw new ValidationError('assessmentId must be a valid UUID.');
    }
    const unacknowledgedOnly =
      url.searchParams.get('unacknowledgedOnly') === 'true' ||
      url.searchParams.get('unacknowledgedOnly') === '1';
    const rawLimit = url.searchParams.get('limit');
    const parsedLimit = rawLimit ? Number.parseInt(rawLimit, 10) : undefined;

    const driftEvents = await withDb(async (query) => {
      const events = await listOrgDriftEvents(query, {
        orgId: auth.orgId,
        assessmentId,
        unacknowledgedOnly,
        limit: Number.isFinite(parsedLimit) ? parsedLimit : undefined,
        appOrigin: url.origin,
      });
      await recordApiUsageEvent(query, {
        orgId: auth.orgId,
        apiKeyId: auth.keyId,
        routeOrTool: 'GET /api/v1/drift',
        metric: 'mcp_call',
        units: 1,
      });
      return events;
    });

    return NextResponse.json(
      {
        orgId: auth.orgId,
        total: driftEvents.length,
        driftEvents,
        notice: NON_LEGAL_ADVICE_NOTICE,
      },
      {
        headers: { 'Cache-Control': 'private, no-store' },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
