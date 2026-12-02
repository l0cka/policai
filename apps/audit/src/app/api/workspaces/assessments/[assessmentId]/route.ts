import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
import { withDb } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { getOrgAssessmentDetail } from '@/lib/workspace';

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
