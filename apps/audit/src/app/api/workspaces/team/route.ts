import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError, isOrgRole } from '@/lib/auth';
import { withDb, withDbTransaction } from '@/lib/db';
import { createPostmarkTransport } from '@/lib/email';
import { getCurrentSession } from '@/lib/session';
import { createOrgInvitation, listOrgMembersAndInvites } from '@/lib/team';

export async function GET() {
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'viewer');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const team = await withDb((query) =>
    listOrgMembersAndInvites(query, session.activeOrg.id),
  );
  return NextResponse.json({
    seatLimit: session.activeOrg.seatLimit,
    ...team,
  });
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'owner');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const contentType = request.headers.get('content-type') ?? '';
  let email = '';
  let role: unknown = 'contributor';

  if (contentType.includes('application/json')) {
    const body = (await request.json()) as Record<string, unknown>;
    email = String(body.email ?? '');
    role = body.role ?? 'contributor';
  } else {
    const form = await request.formData();
    email = String(form.get('email') ?? '');
    role = form.get('role') ?? 'contributor';
  }

  if (!isOrgRole(role)) {
    return NextResponse.json({ error: 'Invalid role.' }, { status: 400 });
  }

  try {
    const invite = await withDbTransaction((query) =>
      createOrgInvitation(query, {
        orgId: session.activeOrg.id,
        invitedBy: session.user.id,
        email,
        role,
        seatLimit: session.activeOrg.seatLimit,
      }),
    );

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    const postmarkToken = process.env.POSTMARK_SERVER_TOKEN?.trim();
    const fromEmail =
      process.env.AUDIT_FROM_EMAIL?.trim() ?? 'Policai Audit <audit@policai.org>';

    if (postmarkToken) {
      const transport = createPostmarkTransport({
        serverToken: postmarkToken,
        from: fromEmail,
      });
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

    if (contentType.includes('application/json')) {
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
    const message = error instanceof Error ? error.message : 'Unable to invite member.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
