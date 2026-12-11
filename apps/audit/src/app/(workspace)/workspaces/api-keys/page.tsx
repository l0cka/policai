import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ApiKeysPanel } from '@/components/workspace/ApiKeysPanel';
import { getOrgApiUsageSummary, listOrgApiKeys } from '@/lib/api-keys';
import { withDb } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';

export const metadata: Metadata = {
  title: 'API & MCP',
};

export const dynamic = 'force-dynamic';

export default async function WorkspaceApiKeysPage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect('/login?next=/workspaces/api-keys');
  }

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

  return (
    <ApiKeysPanel
      orgName={session.activeOrg.name}
      plan={session.activeOrg.plan}
      planStatus={session.activeOrg.planStatus}
      userRole={session.role}
      initialKeys={data.keys}
      initialUsage={data.usage}
      migrationPending={data.migrationPending}
    />
  );
}
