import type { Metadata } from 'next';
import {
  DemoWorkspaceShell,
  type WorkbenchTab,
} from '@/components/workbench/AssessmentWorkbench';
import {
  DEMO_ACTOR_EMAIL,
  DEMO_ORG_NAME,
  loadDemoAssessmentDetail,
} from '@/lib/demo-workspace';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Interactive Enterprise Sample Workspace — Policai Audit',
  description:
    'Explore a sample Australian AI governance readiness assessment mapped to primary-sourced Policai obligations with zero sign-in required.',
};

const VALID_TABS = new Set<WorkbenchTab>(['overview', 'tracker', 'gaps', 'audit']);

function parseInitialTab(value: string | string[] | undefined): WorkbenchTab {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw && VALID_TABS.has(raw as WorkbenchTab)) {
    return raw as WorkbenchTab;
  }
  return 'overview';
}

export default async function DemoWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, detail] = await Promise.all([searchParams, loadDemoAssessmentDetail()]);
  const initialTab = parseInitialTab(params.tab);

  return (
    <DemoWorkspaceShell
      orgName={DEMO_ORG_NAME}
      actorRole="auditor"
      actorEmail={DEMO_ACTOR_EMAIL}
      initialDetail={detail}
      initialTab={initialTab}
    />
  );
}
