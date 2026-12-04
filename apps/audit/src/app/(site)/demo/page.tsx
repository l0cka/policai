import type { Metadata } from 'next';
import { DemoWorkspaceShell } from '@/components/workbench/DemoWorkspaceShell';
import { parseInitialTab } from '@/components/workbench/workbench-tabs';
import { buildDemoAiSystems } from '@/lib/demo-ai-systems-fixture';
import { buildDemoReviewData } from '@/lib/demo-review-fixture';
import {
  DEMO_ACTOR_EMAIL,
  DEMO_ORG_NAME,
  loadDemoAssessmentDetail,
} from '@/lib/demo-workspace';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sample workspace',
  description:
    'Explore a sample Australian AI governance readiness assessment mapped to primary-sourced Policai obligations with zero sign-in required.',
};

export default async function DemoWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, detail] = await Promise.all([searchParams, loadDemoAssessmentDetail()]);
  const initialTab = parseInitialTab(params.tab);
  const demoReviewData = buildDemoReviewData(detail.catalog);
  const demoAiSystems = buildDemoAiSystems(
    detail,
    demoReviewData.reviews.map((review) => review.id),
  );

  return (
    <DemoWorkspaceShell
      orgName={DEMO_ORG_NAME}
      actorRole="auditor"
      actorEmail={DEMO_ACTOR_EMAIL}
      initialDetail={detail}
      initialTab={initialTab}
      initialReviews={demoReviewData.reviews}
      initialCustomRules={demoReviewData.customRules}
      initialAiSystems={demoAiSystems}
    />
  );
}
