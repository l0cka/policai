import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { WorkspaceHub, type StatusFilter } from '@/components/workspace/WorkspaceHub';
import { withDb } from '@/lib/db';
import { listOrgCustomRules } from '@/lib/review-store';
import { getCurrentSession } from '@/lib/session';
import { listOrgMembersAndInvites } from '@/lib/team';
import { listOrgAssessments } from '@/lib/workspace';

export const metadata: Metadata = {
  title: 'Workspaces',
};

export const dynamic = 'force-dynamic';

function parseStatusFilter(value: string | string[] | undefined): StatusFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'archived' || raw === 'all') return raw;
  return 'active';
}

export default async function WorkspacesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getCurrentSession();
  if (!session) {
    redirect('/login');
  }

  const params = await searchParams;
  const { assessments, team, customRules } = await withDb(async (query) => ({
    assessments: await listOrgAssessments(query, session.activeOrg.id),
    team: await listOrgMembersAndInvites(query, session.activeOrg.id),
    customRules: await listOrgCustomRules(query, { orgId: session.activeOrg.id }),
  }));

  return (
    <WorkspaceHub
      session={session}
      assessments={assessments}
      team={team}
      customRules={customRules}
      statusFilter={parseStatusFilter(params.status)}
      notices={{
        subscribed: params.subscribed === '1',
        invited: params.invited === '1',
        alertsSaved: params.alerts_saved === '1',
        upgradePrompt: params.upgrade === '1',
      }}
    />
  );
}
