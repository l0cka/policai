import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { AssessmentWorkbench } from '@/components/workbench/AssessmentWorkbench';
import { parseInitialTab } from '@/components/workbench/workbench-tabs';
import { listAssessmentAiSystems } from '@/lib/ai-systems-store';
import { withDb } from '@/lib/db';
import { listAssessmentReviews, listOrgCustomRules } from '@/lib/review-store';
import { getCurrentSession } from '@/lib/session';
import { getOrgAssessmentDetail } from '@/lib/workspace';

export const metadata: Metadata = {
  title: 'Assessment',
};

export const dynamic = 'force-dynamic';

export default async function AssessmentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ assessmentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getCurrentSession();
  if (!session) {
    redirect('/login');
  }

  const [{ assessmentId }, queryParams] = await Promise.all([params, searchParams]);
  const initialTab = parseInitialTab(queryParams.tab);
  const acknowledged = queryParams.acknowledged === '1';

  const { detail, reviews, customRules, aiSystems } = await withDb(async (query) => {
    const assessmentDetail = await getOrgAssessmentDetail(query, {
      orgId: session.activeOrg.id,
      assessmentId,
    });
    if (!assessmentDetail) {
      return { detail: null, reviews: [], customRules: [], aiSystems: [] };
    }
    const [assessmentReviews, orgRules, assessmentSystems] = await Promise.all([
      listAssessmentReviews(query, {
        orgId: session.activeOrg.id,
        assessmentId,
      }),
      listOrgCustomRules(query, {
        orgId: session.activeOrg.id,
      }),
      listAssessmentAiSystems(query, {
        orgId: session.activeOrg.id,
        assessmentId,
      }),
    ]);
    return {
      detail: assessmentDetail,
      reviews: assessmentReviews,
      customRules: orgRules,
      aiSystems: assessmentSystems,
    };
  });

  if (!detail) {
    notFound();
  }

  return (
    <div>
      {acknowledged ? (
        <div className="audit-banner app-flash" role="status">
          Source drift event acknowledged and pinned hashes updated.
        </div>
      ) : null}

      <AssessmentWorkbench
        mode="workspace"
        orgName={session.activeOrg.name}
        actorRole={session.role}
        actorEmail={session.user.email}
        detail={detail}
        initialTab={initialTab}
        initialReviews={reviews}
        initialCustomRules={customRules}
        initialAiSystems={aiSystems}
      />
    </div>
  );
}
