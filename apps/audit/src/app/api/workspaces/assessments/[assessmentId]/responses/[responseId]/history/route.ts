import { NextResponse } from 'next/server';
import { errorResponse } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDb } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { getResponseAttestationHistory } from '@/lib/workspace';

export async function GET(
  _request: Request,
  context: { params: Promise<{ assessmentId: string; responseId: string }> },
) {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'viewer');

    const { assessmentId, responseId } = await context.params;
    const history = await withDb((query) =>
      getResponseAttestationHistory(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        responseId,
        actorRole: session.role,
      }),
    );

    if (!history) {
      return NextResponse.json({ error: 'Obligation response not found.' }, { status: 404 });
    }

    return NextResponse.json(history);
  } catch (error) {
    return errorResponse(error);
  }
}
