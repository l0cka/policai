import { NextResponse } from 'next/server';
import { getAssessmentObligationsWithProvenance } from '@/lib/agent-mcp';
import { errorResponse } from '@/lib/api';
import {
  authenticateBearerRequest,
  checkAuditApiRateLimit,
  recordApiUsageEvent,
} from '@/lib/api-keys';
import { withDb } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';
import { isRemediationPriority } from '@/lib/taxonomy';
import { isReadinessStatus, isUuid, listOrgAssessments } from '@/lib/workspace';

export async function GET(request: Request) {
  try {
    const auth = await authenticateBearerRequest(request, 'read:assessments', {
      metric: 'mcp_call',
    });

    const limited = await checkAuditApiRateLimit(request, auth.orgId);
    if (limited) return limited;

    const url = new URL(request.url);
    const assessmentId = url.searchParams.get('assessmentId')?.trim() || '';

    if (assessmentId) {
      if (!isUuid(assessmentId)) {
        throw new ValidationError('assessmentId must be a valid UUID.');
      }
      const rawStatus = url.searchParams.get('readinessStatus')?.trim();
      const readinessStatus =
        rawStatus && rawStatus.length > 0
          ? isReadinessStatus(rawStatus)
            ? rawStatus
            : (() => {
                throw new ValidationError('Invalid readinessStatus filter.');
              })()
          : undefined;
      const rawPriority = url.searchParams.get('priority')?.trim();
      const priority =
        rawPriority && rawPriority.length > 0
          ? isRemediationPriority(rawPriority)
            ? rawPriority
            : (() => {
                throw new ValidationError('Invalid priority filter.');
              })()
          : undefined;
      const policyId = url.searchParams.get('policyId')?.trim() || undefined;
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit ? Number.parseInt(rawLimit, 10) : undefined;

      const detail = await withDb(async (query) => {
        const result = await getAssessmentObligationsWithProvenance(query, {
          orgId: auth.orgId,
          assessmentId,
          readinessStatus,
          policyId,
          priority,
          limit: Number.isFinite(limit) ? limit : undefined,
        });
        await recordApiUsageEvent(query, {
          orgId: auth.orgId,
          apiKeyId: auth.keyId,
          routeOrTool: 'GET /api/v1/assessments',
          metric: 'mcp_call',
          units: 1,
        });
        return result;
      });

      if (!detail) {
        return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
      }

      return NextResponse.json(detail, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }

    const rawLifecycle = url.searchParams.get('status')?.trim() || 'all';
    if (rawLifecycle !== 'active' && rawLifecycle !== 'archived' && rawLifecycle !== 'all') {
      throw new ValidationError('status must be active, archived, or all.');
    }

    const assessments = await withDb(async (query) => {
      const list = await listOrgAssessments(query, auth.orgId);
      await recordApiUsageEvent(query, {
        orgId: auth.orgId,
        apiKeyId: auth.keyId,
        routeOrTool: 'GET /api/v1/assessments',
        metric: 'mcp_call',
        units: 1,
      });
      return rawLifecycle === 'all'
        ? list
        : list.filter((item) => item.status === rawLifecycle);
    });

    return NextResponse.json(
      {
        orgId: auth.orgId,
        statusFilter: rawLifecycle,
        total: assessments.length,
        assessments,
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
