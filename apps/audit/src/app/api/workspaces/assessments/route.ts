import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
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
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'viewer');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const assessments = await withDb((query) =>
    listOrgAssessments(query, session.activeOrg.id),
  );
  return NextResponse.json({ org: session.activeOrg, assessments });
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'contributor');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const contentType = request.headers.get('content-type') ?? '';
  let title = '';
  let matterOrSystemRef = '';
  let scope: PackScopeParams;

  if (contentType.includes('application/json')) {
    const body = (await request.json()) as Record<string, unknown>;
    title = String(body.title ?? '');
    matterOrSystemRef = String(body.matterOrSystemRef ?? '');
    scope = {
      packKind: isPackKind(body.packKind) ? body.packKind : 'organisation_pack',
      audiences: toStringList(body.audiences),
      jurisdictions: toStringList(body.jurisdictions),
      policyIds: toStringList(body.policyIds),
    };
  } else {
    const form = await request.formData();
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

  try {
    const catalog = await fetchAuditCatalog();
    const created = await withDbTransaction((query) =>
      createAssessment(query, {
        orgId: session.activeOrg.id,
        userId: session.user.id,
        plan: session.activeOrg.plan,
        title,
        matterOrSystemRef,
        scope,
        catalog,
      }),
    );

    if (contentType.includes('application/json')) {
      return NextResponse.json(created, { status: 201 });
    }
    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    return NextResponse.redirect(
      new URL(`/workspaces/${created.assessmentId}`, origin),
      303,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create assessment.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
