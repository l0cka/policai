import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { isRemediationPriority } from '@/lib/taxonomy';
import {
  isReadinessStatus,
  parseEvidenceLinks,
  updateObligationResponse,
} from '@/lib/workspace';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ assessmentId: string; responseId: string }> },
) {
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'contributor');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const { assessmentId, responseId } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (body.readinessStatus !== undefined && !isReadinessStatus(body.readinessStatus)) {
    return NextResponse.json({ error: 'Invalid readinessStatus.' }, { status: 400 });
  }
  if (body.priority !== undefined && !isRemediationPriority(body.priority)) {
    return NextResponse.json(
      { error: 'Invalid priority. Must be critical, high, medium, or low.' },
      { status: 400 },
    );
  }

  try {
    const result = await withDbTransaction((query) =>
      updateObligationResponse(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        responseId,
        actorUserId: session.user.id,
        actorEmail: session.user.email,
        actorRole: session.role,
        patch: {
          readinessStatus:
            body.readinessStatus !== undefined && isReadinessStatus(body.readinessStatus)
              ? body.readinessStatus
              : undefined,
          controlRef:
            body.controlRef !== undefined
              ? body.controlRef === null
                ? null
                : String(body.controlRef)
              : undefined,
          priority:
            body.priority !== undefined && isRemediationPriority(body.priority)
              ? body.priority
              : undefined,
          remediationPlan:
            body.remediationPlan !== undefined ? String(body.remediationPlan) : undefined,
          ownerName:
            body.ownerName !== undefined
              ? body.ownerName === null
                ? null
                : String(body.ownerName)
              : undefined,
          controlNotes:
            body.controlNotes !== undefined ? String(body.controlNotes) : undefined,
          evidenceLinks:
            body.evidenceLinks !== undefined
              ? parseEvidenceLinks(body.evidenceLinks)
              : undefined,
          dueDate:
            body.dueDate !== undefined
              ? body.dueDate === null
                ? null
                : String(body.dueDate)
              : undefined,
          attestationNote:
            body.attestationNote !== undefined
              ? body.attestationNote === null
                ? null
                : String(body.attestationNote)
              : undefined,
        },
      }),
    );

    if (!result) {
      return NextResponse.json({ error: 'Obligation response not found.' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : 'Unable to update response.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
