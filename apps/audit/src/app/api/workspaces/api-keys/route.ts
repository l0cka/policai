import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, readJsonBody } from '@/lib/api';
import {
  checkAuditApiRateLimit,
  createOrgApiKey,
  getOrgApiUsageSummary,
  listOrgApiKeys,
} from '@/lib/api-keys';
import { assertOrgRole } from '@/lib/auth';
import { withDb, withDbTransaction } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';

export async function GET(request: Request) {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'auditor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const data = await withDb(async (query) => {
      const [{ keys, migrationPending }, usage] = await Promise.all([
        listOrgApiKeys(query, session.activeOrg.id),
        getOrgApiUsageSummary(query, {
          orgId: session.activeOrg.id,
          plan: session.activeOrg.plan,
          planStatus: session.activeOrg.planStatus,
        }),
      ]);
      return {
        keys,
        usage,
        migrationPending: migrationPending || usage.migrationPending,
      };
    });

    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await getCurrentSession();
    assertOrgRole(session, 'auditor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const body = await readJsonBody(request);
    const created = await withDbTransaction((query) =>
      createOrgApiKey(query, {
        orgId: session.activeOrg.id,
        actorUserId: session.user.id,
        actorEmail: session.user.email,
        actorRole: session.role,
        plan: session.activeOrg.plan,
        planStatus: session.activeOrg.planStatus,
        name: typeof body.name === 'string' ? body.name : '',
        role: body.role,
        scopes: body.scopes,
        expiresAt:
          typeof body.expiresAt === 'string' || body.expiresAt === null
            ? body.expiresAt
            : undefined,
      }),
    );

    return NextResponse.json(created, {
      status: 201,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
