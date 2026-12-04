import { NextResponse } from 'next/server';
import {
  assertSameOrigin,
  errorResponse,
  isJsonRequest,
  readFormBody,
  readJsonBody,
} from '@/lib/api';
import { assertOrgRole, isOrgRole } from '@/lib/auth';
import { effectiveSeatLimit } from '@/lib/billing';
import { withDb, withDbTransaction } from '@/lib/db';
import { createPostmarkTransportFromEnv } from '@/lib/email';
import { getCurrentSession } from '@/lib/session';
import { createOrgInvitation, listOrgMembersAndInvites } from '@/lib/team';

export async function GET() {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'viewer');

    const team = await withDb((query) =>
      listOrgMembersAndInvites(query, session.activeOrg.id),
    );
    return NextResponse.json({
      seatLimit: effectiveSeatLimit(session.activeOrg),
      ...team,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'owner');

    const json = isJsonRequest(request);
    let email = '';
    let role: unknown = 'contributor';

    if (json) {
      const body = await readJsonBody(request);
      email = String(body.email ?? '');
      role = body.role ?? 'contributor';
    } else {
      const form = await readFormBody(request);
      email = String(form.get('email') ?? '');
      role = form.get('role') ?? 'contributor';
    }

    if (!isOrgRole(role)) {
      return NextResponse.json({ error: 'Invalid role.' }, { status: 400 });
    }

    const invite = await withDbTransaction((query) =>
      createOrgInvitation(query, {
        orgId: session.activeOrg.id,
        invitedBy: session.user.id,
        email,
        role,
        seatLimit: session.activeOrg.seatLimit,
        plan: session.activeOrg.plan,
        planStatus: session.activeOrg.planStatus,
      }),
    );

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    const transport = createPostmarkTransportFromEnv();

    if (transport) {
      await transport.send({
        to: invite.email,
        subject: `You have been invited to ${session.activeOrg.name} on Policai Audit`,
        tag: 'audit-team-invite',
        textBody: [
          `${session.user.email} invited you to join ${session.activeOrg.name} on Policai Audit as a ${invite.role}.`,
          '',
          `Sign in with this email address to accept your invitation: ${origin}/login`,
          '',
          'This invitation expires in 7 days.',
        ].join('\n'),
      });
    }

    if (json) {
      return NextResponse.json(
        {
          inviteId: invite.inviteId,
          email: invite.email,
          role: invite.role,
          expiresAt: invite.expiresAt,
        },
        { status: 201 },
      );
    }

    return NextResponse.redirect(new URL('/workspaces?invited=1', origin), 303);
  } catch (error) {
    return errorResponse(error);
  }
}
