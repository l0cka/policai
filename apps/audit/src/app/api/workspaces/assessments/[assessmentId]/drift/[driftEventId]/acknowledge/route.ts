import { NextResponse } from 'next/server';
import {
  assertSameOrigin,
  errorResponse,
  isJsonRequest,
  readFormBody,
  readJsonBody,
} from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { acknowledgeDriftEvent } from '@/lib/drift-sync';
import { getCurrentSession } from '@/lib/session';
import {
  isAcknowledgedDriftNextStatus,
  type AcknowledgedDriftNextStatus,
} from '@/lib/workspace';

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string; driftEventId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'auditor');

    const { assessmentId, driftEventId } = await context.params;
    const json = isJsonRequest(request);
    const contentType = request.headers.get('content-type') ?? '';
    let note: string | null = null;
    let rawNextStatus: unknown = undefined;

    if (json) {
      const body = await readJsonBody(request);
      note = typeof body.note === 'string' ? body.note : null;
      rawNextStatus = body.nextStatus;
    } else if (contentType.includes('form')) {
      const form = await readFormBody(request);
      const rawNote = form.get('note');
      note = typeof rawNote === 'string' ? rawNote : null;
      const formNextStatus = form.get('nextStatus');
      if (typeof formNextStatus === 'string' && formNextStatus.trim()) {
        rawNextStatus = formNextStatus.trim();
      }
    }

    let nextStatus: AcknowledgedDriftNextStatus = 'evidence_recorded';
    if (rawNextStatus !== undefined && rawNextStatus !== null && rawNextStatus !== '') {
      if (!isAcknowledgedDriftNextStatus(rawNextStatus)) {
        return NextResponse.json(
          {
            error:
              'Invalid nextStatus. Must be evidence_recorded, gap_identified, not_assessed, or not_applicable_documented.',
          },
          { status: 400 },
        );
      }
      nextStatus = rawNextStatus;
    }

    const result = await withDbTransaction((query) =>
      acknowledgeDriftEvent(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        driftEventId,
        actorUserId: session.user.id,
        actorRole: session.role,
        nextStatus,
        note,
      }),
    );

    if (!result) {
      return NextResponse.json({ error: 'Drift event not found.' }, { status: 404 });
    }

    if (json) {
      return NextResponse.json(result);
    }

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    return NextResponse.redirect(
      new URL(`/workspaces/${assessmentId}?acknowledged=1`, origin),
      303,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
