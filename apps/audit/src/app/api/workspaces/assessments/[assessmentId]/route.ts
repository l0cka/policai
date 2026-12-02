import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
import { withDb, withDbTransaction } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { getOrgAssessmentDetail, updateAssessmentMeta } from '@/lib/workspace';

export async function GET(
  _request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'viewer');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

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
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'auditor');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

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
  try {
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
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : 'Unable to update assessment.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
