import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDb, withDbTransaction } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { getOrgAssessmentDetail, updateAssessmentMeta } from '@/lib/workspace';

export async function GET(
  _request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'viewer');

    const { assessmentId } = await context.params;
    const detail = await withDb((query) =>
      getOrgAssessmentDetail(query, {
        orgId: session.activeOrg.id,
        assessmentId,
      }),
    );

    if (!detail) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'auditor');

    const body = await readJsonBody(request);
    if (
      body.status !== undefined &&
      body.status !== 'active' &&
      body.status !== 'archived'
    ) {
      return NextResponse.json(
        { error: 'Assessment status must be active or archived.' },
        { status: 400 },
      );
    }

    const { assessmentId } = await context.params;
    const assessment = await withDbTransaction((query) =>
      updateAssessmentMeta(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        actorRole: session.role,
        patch: {
          title: body.title !== undefined ? String(body.title) : undefined,
          matterOrSystemRef:
            body.matterOrSystemRef !== undefined
              ? body.matterOrSystemRef === null
                ? null
                : String(body.matterOrSystemRef)
              : undefined,
          status:
            body.status === 'active' || body.status === 'archived'
              ? body.status
              : undefined,
        },
      }),
    );

    if (!assessment) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }
    return NextResponse.json({ assessment });
  } catch (error) {
    return errorResponse(error);
  }
}
