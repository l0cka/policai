import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, optionalText, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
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
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const { assessmentId, responseId } = await context.params;
    const body = await readJsonBody(request);

    if (body.readinessStatus !== undefined && !isReadinessStatus(body.readinessStatus)) {
      return NextResponse.json({ error: 'Invalid readinessStatus.' }, { status: 400 });
    }
    if (body.priority !== undefined && !isRemediationPriority(body.priority)) {
      return NextResponse.json(
        { error: 'Invalid priority. Must be critical, high, medium, or low.' },
        { status: 400 },
      );
    }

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
          controlRef: optionalText(body.controlRef),
          priority:
            body.priority !== undefined && isRemediationPriority(body.priority)
              ? body.priority
              : undefined,
          remediationPlan:
            body.remediationPlan !== undefined ? String(body.remediationPlan) : undefined,
          ownerName: optionalText(body.ownerName),
          controlNotes: body.controlNotes !== undefined ? String(body.controlNotes) : undefined,
          evidenceLinks:
            body.evidenceLinks !== undefined ? parseEvidenceLinks(body.evidenceLinks) : undefined,
          dueDate: optionalText(body.dueDate),
          attestationNote: optionalText(body.attestationNote),
        },
      }),
    );

    if (!result) {
      return NextResponse.json({ error: 'Obligation response not found.' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
