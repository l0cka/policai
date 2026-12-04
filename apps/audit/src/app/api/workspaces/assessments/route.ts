import { NextResponse } from 'next/server';
import {
  assertSameOrigin,
  errorResponse,
  isJsonRequest,
  readFormBody,
  readJsonBody,
} from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { fetchAuditCatalog, type PackScopeParams } from '@/lib/catalog';
import { withDb, withDbTransaction } from '@/lib/db';
import { isPackKind } from '@/lib/pricing';
import { getCurrentSession } from '@/lib/session';
import { createAssessment, listOrgAssessments } from '@/lib/workspace';

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export async function GET() {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'viewer');

    const assessments = await withDb((query) =>
      listOrgAssessments(query, session.activeOrg.id),
    );
    return NextResponse.json({ org: session.activeOrg, assessments });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const json = isJsonRequest(request);
    let title = '';
    let matterOrSystemRef = '';
    let scope: PackScopeParams;

    if (json) {
      const body = await readJsonBody(request);
      title = String(body.title ?? '');
      matterOrSystemRef = String(body.matterOrSystemRef ?? '');
      scope = {
        packKind: isPackKind(body.packKind) ? body.packKind : 'organisation_pack',
        audiences: toStringList(body.audiences),
        jurisdictions: toStringList(body.jurisdictions),
        policyIds: toStringList(body.policyIds),
      };
    } else {
      const form = await readFormBody(request);
      title = String(form.get('title') ?? '');
      matterOrSystemRef = String(form.get('matterOrSystemRef') ?? '');
      const rawPackKind = form.get('packKind');
      scope = {
        packKind: isPackKind(rawPackKind) ? rawPackKind : 'organisation_pack',
        audiences: toStringList(form.getAll('audiences')),
        jurisdictions: toStringList(form.getAll('jurisdictions')),
        policyIds: toStringList(form.get('policyIds') ?? ''),
      };
    }

    const catalog = await fetchAuditCatalog();
    const created = await withDbTransaction((query) =>
      createAssessment(query, {
        orgId: session.activeOrg.id,
        userId: session.user.id,
        plan: session.activeOrg.plan,
        planStatus: session.activeOrg.planStatus,
        title,
        matterOrSystemRef,
        scope,
        catalog,
      }),
    );

    if (json) {
      return NextResponse.json(created, { status: 201 });
    }
    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    return NextResponse.redirect(
      new URL(`/workspaces/${created.assessmentId}`, origin),
      303,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
