import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
import { withDb } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { getResponseAttestationHistory } from '@/lib/workspace';

export async function GET(
  _request: Request,
  context: { params: Promise<{ assessmentId: string; responseId: string }> },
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

  const { assessmentId, responseId } = await context.params;
  try {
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
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
