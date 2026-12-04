import { NextResponse } from 'next/server';
import { runPrivateDocumentTriageForOrg } from '@/lib/agent-mcp';
import { errorResponse, readJsonBody } from '@/lib/api';
import {
  authenticateBearerRequest,
  checkAuditApiRateLimit,
  recordApiUsageEvent,
} from '@/lib/api-keys';
import { withDb, withDbTransaction } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';
import { listAssessmentReviews } from '@/lib/review-store';
import { isUuid } from '@/lib/workspace';

export async function GET(request: Request) {
  try {
    const auth = await authenticateBearerRequest(request, 'read:assessments', {
      metric: 'mcp_call',
    });

    const limited = await checkAuditApiRateLimit(request, auth.orgId);
    if (limited) return limited;

    const url = new URL(request.url);
    const assessmentId = url.searchParams.get('assessmentId')?.trim() || '';
    if (!isUuid(assessmentId)) {
      throw new ValidationError('assessmentId query parameter must be a valid UUID.');
    }

    const reviews = await withDb(async (query) => {
      const check = await query<{ id: string }>(
        `SELECT id FROM assessments WHERE id = $1 AND org_id = $2`,
        [assessmentId, auth.orgId],
      );
      if (!check.rows[0]) return null;
      const items = await listAssessmentReviews(query, {
        orgId: auth.orgId,
        assessmentId,
      });
      await recordApiUsageEvent(query, {
        orgId: auth.orgId,
        apiKeyId: auth.keyId,
        routeOrTool: 'GET /api/v1/reviews',
        metric: 'mcp_call',
        units: 1,
      });
      return items;
    });

    if (reviews === null) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    return NextResponse.json(
      {
        orgId: auth.orgId,
        assessmentId,
        total: reviews.length,
        reviews,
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

export async function POST(request: Request) {
  try {
    const auth = await authenticateBearerRequest(request, 'write:reviews', {
      metric: 'doc_triage',
    });

    const limited = await checkAuditApiRateLimit(request, auth.orgId);
    if (limited) return limited;

    const body = await readJsonBody(request);
    const assessmentId = typeof body.assessmentId === 'string' ? body.assessmentId.trim() : '';
    const content =
      typeof body.content === 'string'
        ? body.content
        : typeof body.text === 'string'
          ? body.text
          : '';
    const title = typeof body.title === 'string' ? body.title : undefined;
    const documentName = typeof body.documentName === 'string' ? body.documentName : undefined;
    const sourceFormat =
      body.sourceFormat === 'md' || body.sourceFormat === 'txt' ? body.sourceFormat : undefined;
    const persist = typeof body.persist === 'boolean' ? body.persist : true;

    const result = await runPrivateDocumentTriageForOrg({
      runQuery: withDb,
      runTransaction: withDbTransaction,
      auth,
      assessmentId,
      title,
      documentName,
      documentType: body.documentType,
      content,
      sourceFormat,
      persist,
    });

    await withDb((query) =>
      recordApiUsageEvent(query, {
        orgId: auth.orgId,
        apiKeyId: auth.keyId,
        routeOrTool: 'POST /api/v1/reviews',
        metric: 'doc_triage',
        units: 1,
      }),
    );

    return NextResponse.json(result, {
      status: 201,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
