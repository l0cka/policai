import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import {
  WorkspaceHub,
  type StatusFilter,
  type WorkspaceAssessmentDraft,
  type WorkspaceBillingSelection,
} from '@/components/workspace/WorkspaceHub';
import { parseScopeParams } from '@/lib/catalog';
import { withDb } from '@/lib/db';
import { listOrgCustomRules } from '@/lib/review-store';
import { getCurrentSession } from '@/lib/session';
import { listOrgMembersAndInvites } from '@/lib/team';
import { listOrgAssessments } from '@/lib/workspace';

export const metadata: Metadata = {
  title: 'Workspaces',
};

export const dynamic = 'force-dynamic';

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function parseStatusFilter(value: string | string[] | undefined): StatusFilter {
  const raw = firstParam(value);
  if (raw === 'archived' || raw === 'all') return raw;
  return 'active';
}

function toUrlSearchParams(params: Record<string, string | string[] | undefined>): URLSearchParams {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item) query.append(key, item);
      }
    } else if (value) {
      query.set(key, value);
    }
  }
  return query;
}

function parseAssessmentDraft(
  params: Record<string, string | string[] | undefined>,
  query: URLSearchParams,
): WorkspaceAssessmentDraft | null {
  const scope = parseScopeParams(query);
  const title = firstParam(params.title).trim().slice(0, 160);
  const matterOrSystemRef = firstParam(params.ref).trim().slice(0, 120);
  const hasPackParam = query.has('pack');
  if (
    !title &&
    !matterOrSystemRef &&
    !hasPackParam &&
    scope.jurisdictions.length === 0 &&
    scope.audiences.length === 0 &&
    scope.policyIds.length === 0
  ) {
    return null;
  }
  return {
    ...(title ? { title } : {}),
    ...(matterOrSystemRef ? { matterOrSystemRef } : {}),
    packKind: scope.packKind,
    jurisdictions: scope.jurisdictions,
    audiences: scope.audiences,
    policyIds: scope.policyIds,
  };
}

function parseBillingSelection(
  params: Record<string, string | string[] | undefined>,
): WorkspaceBillingSelection | null {
  const rawPlan = firstParam(params.plan).trim().toLowerCase();
  const rawInterval = firstParam(params.interval).trim().toLowerCase();
  const plan =
    rawPlan === 'practitioner' || rawPlan === 'team' ? rawPlan : null;
  const interval: 'month' | 'year' = rawInterval === 'year' ? 'year' : 'month';
  if (!plan && rawInterval !== 'year' && rawInterval !== 'month') {
    return null;
  }
  return { plan, interval };
}

export default async function WorkspacesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = toUrlSearchParams(params);
  const session = await getCurrentSession();
  if (!session) {
    const target = query.toString() ? `/workspaces?${query.toString()}` : '/workspaces';
    const loginParams = new URLSearchParams();
    loginParams.set('redirectTo', target);
    const prefillEmail = firstParam(params.email).trim();
    if (prefillEmail) {
      loginParams.set('email', prefillEmail);
    }
    redirect(`/login?${loginParams.toString()}`);
  }

  const { assessments, team, customRules } = await withDb(async (dbQuery) => ({
    assessments: await listOrgAssessments(dbQuery, session.activeOrg.id),
    team: await listOrgMembersAndInvites(dbQuery, session.activeOrg.id),
    customRules: await listOrgCustomRules(dbQuery, { orgId: session.activeOrg.id }),
  }));

  const initialAssessmentDraft = parseAssessmentDraft(params, query);
  const initialBilling = parseBillingSelection(params);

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
      initialAssessmentDraft={initialAssessmentDraft}
      initialBilling={initialBilling}
    />
  );
}
