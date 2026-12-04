import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, optionalText, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { isRemediationPriority } from '@/lib/taxonomy';
import { bulkUpdateObligationResponses } from '@/lib/workspace';

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const body = await readJsonBody(request);
    const patchRaw =
      body.patch && typeof body.patch === 'object' && !Array.isArray(body.patch)
        ? (body.patch as Record<string, unknown>)
        : null;

    if (!patchRaw) {
      return NextResponse.json({ error: 'A patch object is required.' }, { status: 400 });
    }

    if (body.readinessStatus !== undefined || patchRaw.readinessStatus !== undefined) {
      return NextResponse.json(
        {
          error:
            'Bulk updates cannot modify readinessStatus; update individual obligations to preserve attestation integrity.',
        },
        { status: 400 },
      );
    }

    if (patchRaw.priority !== undefined && !isRemediationPriority(patchRaw.priority)) {
      return NextResponse.json(
        { error: 'Invalid priority. Must be critical, high, medium, or low.' },
        { status: 400 },
      );
    }

    if (!Array.isArray(body.responseIds)) {
      return NextResponse.json({ error: 'responseIds must be an array of UUIDs.' }, { status: 400 });
    }

    const responseIds = body.responseIds.map((item) => String(item));
    const { assessmentId } = await context.params;

    const result = await withDbTransaction((query) =>
      bulkUpdateObligationResponses(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        actorRole: session.role,
        responseIds,
        patch: {
          ownerName: optionalText(patchRaw.ownerName),
          dueDate: optionalText(patchRaw.dueDate),
          priority:
            patchRaw.priority !== undefined && isRemediationPriority(patchRaw.priority)
              ? patchRaw.priority
              : undefined,
          controlRef: optionalText(patchRaw.controlRef),
        },
      }),
    );

    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
