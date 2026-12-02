import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
import { withDb } from '@/lib/db';
import {
  buildAuditPackDocument,
  type ExportResponseOverlay,
  renderAuditPackCsv,
  renderAuditPackHtml,
  renderAuditPackJson,
  renderAuditPackMarkdown,
} from '@/lib/export-pack';
import { getCurrentSession } from '@/lib/session';
import { getOrgAssessmentDetail } from '@/lib/workspace';

export async function GET(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'viewer');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const format = new URL(request.url).searchParams.get('format') ?? 'html';
  if (!['html', 'csv', 'json', 'md'].includes(format)) {
    return NextResponse.json({ error: 'Unsupported format.' }, { status: 400 });
  }

  const { assessmentId } = await context.params;
  const detail = await withDb((query) =>
    getOrgAssessmentDetail(query, {
      orgId: session.activeOrg.id,
      assessmentId,
    }),
  );

  if (!detail) {
    return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
  }

  const responsesByObligationId: Record<string, ExportResponseOverlay> = {};
  for (const response of detail.responses) {
    responsesByObligationId[response.obligationId] = {
      readinessStatus: response.readinessStatus,
      ownerName: response.ownerName,
      controlNotes: response.controlNotes,
      evidenceLinks: response.evidenceLinks,
      dueDate: response.dueDate,
      attestedAt: response.attestedAt,
    };
  }

  const doc = buildAuditPackDocument({
    catalog: detail.catalog,
    scope: {
      packKind: 'organisation_pack',
      audiences: detail.assessment.audiences,
      jurisdictions: detail.assessment.jurisdictions,
      policyIds: detail.assessment.selectedPolicyIds,
    },
    packTitle: detail.assessment.title,
    preparedFor: `${session.activeOrg.name} (${session.user.email})`,
    responsesByObligationId,
  });

  const safeSlug = detail.assessment.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const filenameBase = `policai-audit-${safeSlug || 'workspace'}-${doc.catalogVersion.slice(0, 8)}`;

  if (format === 'csv') {
    return new NextResponse(renderAuditPackCsv(doc), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }
  if (format === 'json') {
    return new NextResponse(renderAuditPackJson(doc), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.json"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }
  if (format === 'md') {
    return new NextResponse(renderAuditPackMarkdown(doc), {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.md"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  return new NextResponse(renderAuditPackHtml(doc), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  });
}
