import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse } from '@/lib/api';
import { checkAuditApiRateLimit, revokeOrgApiKey } from '@/lib/api-keys';
import { assertOrgRole } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ keyId: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await getCurrentSession();
    assertOrgRole(session, 'auditor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { keyId } = await context.params;
    const revoked = await withDbTransaction((query) =>
      revokeOrgApiKey(query, {
        orgId: session.activeOrg.id,
        keyId,
        actorRole: session.role,
      }),
    );

    if (!revoked) {
      return NextResponse.json({ error: 'API key not found.' }, { status: 404 });
    }

    return NextResponse.json(
      {
        revoked: true,
        keyId: revoked.id,
        revokedAt: revoked.revokedAt,
      },
      {
        headers: { 'Cache-Control': 'private, no-store' },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
