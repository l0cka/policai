import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { isRemediationPriority } from '@/lib/taxonomy';
import { bulkUpdateObligationResponses } from '@/lib/workspace';

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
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

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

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

  try {
    const result = await withDbTransaction((query) =>
      bulkUpdateObligationResponses(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        actorRole: session.role,
        responseIds,
        patch: {
          ownerName:
            patchRaw.ownerName !== undefined
              ? patchRaw.ownerName === null
                ? null
                : String(patchRaw.ownerName)
              : undefined,
          dueDate:
            patchRaw.dueDate !== undefined
              ? patchRaw.dueDate === null
                ? null
                : String(patchRaw.dueDate)
              : undefined,
          priority:
            patchRaw.priority !== undefined && isRemediationPriority(patchRaw.priority)
              ? patchRaw.priority
              : undefined,
          controlRef:
            patchRaw.controlRef !== undefined
              ? patchRaw.controlRef === null
                ? null
                : String(patchRaw.controlRef)
              : undefined,
        },
      }),
    );

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : 'Unable to apply bulk update.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
