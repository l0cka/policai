import { NextResponse } from 'next/server';
import { listAssessmentAiSystems } from '@/lib/ai-systems-store';
import { errorResponse } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDb } from '@/lib/db';
import {
  buildAuditPackDocument,
  type ExportResponseOverlay,
  type ExportView,
  renderAuditPackCsv,
  renderAuditPackHtml,
  renderAuditPackJson,
  renderAuditPackMarkdown,
} from '@/lib/export-pack';
import { listAssessmentReviews } from '@/lib/review-store';
import { getCurrentSession } from '@/lib/session';
import { getOrgAssessmentDetail } from '@/lib/workspace';

const WORKSPACE_VIEWS = new Set<ExportView>(['full', 'executive', 'gaps']);

export async function GET(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'viewer');

    const url = new URL(request.url);
    const format = url.searchParams.get('format') ?? 'html';
    if (!['html', 'csv', 'json', 'md'].includes(format)) {
      return NextResponse.json({ error: 'Unsupported format.' }, { status: 400 });
    }

    const rawView = url.searchParams.get('view') ?? 'full';
    if (!WORKSPACE_VIEWS.has(rawView as ExportView)) {
      return NextResponse.json(
        { error: 'Unsupported view. Must be full, executive, or gaps.' },
        { status: 400 },
      );
    }
    const view = rawView as ExportView;

    const { assessmentId } = await context.params;
    const { detail, aiSystems, reviews } = await withDb(async (query) => {
      const assessmentDetail = await getOrgAssessmentDetail(query, {
        orgId: session.activeOrg.id,
        assessmentId,
      });
      if (!assessmentDetail) {
        return { detail: null, aiSystems: [], reviews: [] };
      }
      const [systems, assessmentReviews] = await Promise.all([
        listAssessmentAiSystems(query, {
          orgId: session.activeOrg.id,
          assessmentId,
        }),
        listAssessmentReviews(query, {
          orgId: session.activeOrg.id,
          assessmentId,
        }),
      ]);
      return {
        detail: assessmentDetail,
        aiSystems: systems,
        reviews: assessmentReviews,
      };
    });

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
        attestedByEmail: response.attestedByEmail,
        controlRef: response.controlRef,
        priority: response.priority,
        remediationPlan: response.remediationPlan,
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
      driftEvents: detail.driftEvents,
      aiSystems,
      documentReviews: reviews,
    });

    const safeSlug = detail.assessment.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    const viewSuffix = view === 'full' ? '' : `-${view}`;
    const filenameBase = `policai-audit-${safeSlug || 'workspace'}${viewSuffix}-${doc.catalogVersion.slice(0, 8)}`;

    if (format === 'csv') {
      return new NextResponse(renderAuditPackCsv(doc, { view }), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filenameBase}.csv"`,
          'Cache-Control': 'private, no-store',
        },
      });
    }
    if (format === 'json') {
      return new NextResponse(renderAuditPackJson(doc, { view }), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filenameBase}.json"`,
          'Cache-Control': 'private, no-store',
        },
      });
    }
    if (format === 'md') {
      return new NextResponse(renderAuditPackMarkdown(doc, { view }), {
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filenameBase}.md"`,
          'Cache-Control': 'private, no-store',
        },
      });
    }

    return new NextResponse(renderAuditPackHtml(doc, { view }), {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
