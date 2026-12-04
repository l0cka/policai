import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { OrgRole } from '@/lib/roles';
import type { AssessmentSummary } from '@/lib/workspace';
import { WorkspaceHub, type StatusFilter } from './WorkspaceHub';

function summary(id: string, status: 'active' | 'archived', overrides: Partial<AssessmentSummary> = {}) {
  return {
    id,
    orgId: 'o1',
    title: `Assessment ${id}`,
    matterOrSystemRef: null,
    audiences: [],
    jurisdictions: ['nsw'],
    selectedPolicyIds: [],
    catalogVersion: 'c83fe7eb832e15c1aa0d',
    status,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-11-30T00:00:00Z',
    counts: {
      total: 10,
      evidenceRecorded: 4,
      gapIdentified: 2,
      notApplicableDocumented: 1,
      driftReviewRequired: 1,
      notAssessed: 2,
      overdueGaps: 1,
      unacknowledgedDrifts: 1,
    },
    ...overrides,
  } satisfies AssessmentSummary;
}

function anchorTo(html: string, href: string) {
  return [...html.matchAll(/<a [^>]*>/g)].map((match) => match[0]).find((tag) => tag.includes(`href="${href}"`));
}

function render(role: OrgRole, statusFilter: StatusFilter = 'active') {
  return renderToStaticMarkup(
    <WorkspaceHub
      session={{
        user: { id: 'u1', email: 'owner@example.com.au', displayName: null },
        role,
        activeOrg: {
          id: 'o1',
          name: 'Harbour Legal',
          slug: 'harbour',
          abn: null,
          stripeCustomerId: 'cus_1',
          stripeSubscriptionId: null,
          plan: 'team',
          planStatus: 'active',
          billingInterval: 'month',
          seatLimit: 10,
          role,
        },
      }}
      assessments={[summary('a1', 'active'), summary('a2', 'archived', { title: 'Old review' })]}
      team={{
        members: [
          { userId: 'u1', email: 'owner@example.com.au', displayName: null, role: 'owner', createdAt: '' },
        ],
        invites: [],
      }}
      statusFilter={statusFilter}
      notices={{ subscribed: false, invited: true, alertsSaved: false, upgradePrompt: false }}
    />,
  );
}

describe('WorkspaceHub', () => {
  it('lists only the assessments in the selected status and marks that filter current', () => {
    const html = render('owner');
    expect(html).toContain('href="/workspaces/a1"');
    expect(html).not.toContain('Old review');
    expect(anchorTo(html, '/workspaces?status=active')).toContain('aria-current="page"');
    expect(anchorTo(html, '/workspaces?status=archived')).not.toContain('aria-current');
    expect(render('owner', 'archived')).toContain('Old review');
  });

  it('keeps every form endpoint and field name the API reads', () => {
    const html = render('owner');
    for (const action of [
      '/api/workspaces/assessments',
      '/api/billing/checkout',
      '/api/billing/portal',
      '/api/workspaces/team',
      '/api/workspaces/alerts',
    ]) {
      expect(html).toContain(`action="${action}"`);
    }
    for (const name of [
      'title',
      'matterOrSystemRef',
      'packKind',
      'jurisdictions',
      'audiences',
      'plan',
      'interval',
      'email',
      'role',
      'driftAlertEmail',
      'driftWebhookUrl',
    ]) {
      expect(html).toContain(`name="${name}"`);
    }
  });

  it('hides creation and billing controls from a viewer', () => {
    const html = render('viewer');
    expect(html).not.toContain('action="/api/workspaces/assessments"');
    expect(html).not.toContain('action="/api/billing/checkout"');
    expect(html).toContain('Only workspace owners can manage subscriptions and billing.');
  });

  it('keeps the portfolio region, notices and the legal boundary', () => {
    const html = render('owner');
    expect(html).toContain('aria-label="Organisation portfolio summary"');
    expect(html).toContain('Workspace invitation created and emailed.');
    expect(html).toContain(
      'Statuses record internal audit readiness and primary-source verification only; they are not legal advice or automated compliance determinations.',
    );
  });

  it('renders the monthly/annual billing toggle and supports pre-filled assessment scope and annual plan selection', () => {
    const html = renderToStaticMarkup(
      <WorkspaceHub
        session={{
          user: { id: 'u1', email: 'owner@example.com.au', displayName: null },
          role: 'owner',
          activeOrg: {
            id: 'o1',
            name: 'Harbour Legal',
            slug: 'harbour',
            abn: null,
            stripeCustomerId: null,
            stripeSubscriptionId: null,
            plan: 'free',
            planStatus: 'active',
            billingInterval: null,
            seatLimit: 1,
            role: 'owner',
          },
        }}
        assessments={[]}
        team={{
          members: [
            { userId: 'u1', email: 'owner@example.com.au', displayName: null, role: 'owner', createdAt: '' },
          ],
          invites: [],
        }}
        statusFilter="active"
        notices={{ subscribed: false, invited: false, alertsSaved: false, upgradePrompt: true }}
        initialAssessmentDraft={{
          title: 'Court AI Pack Upgrade',
          packKind: 'court_pack',
          jurisdictions: ['nsw', 'vic'],
          audiences: ['court_user'],
          policyIds: ['nsw-supreme-court-sc-gen-23'],
        }}
        initialBilling={{ plan: 'team', interval: 'year' }}
      />,
    );

    expect(html).toContain('Annual (2 months free)');
    expect(html).toContain('name="interval" value="year"');
    expect(html).toContain('Team $4,490/yr');
    expect(html).toContain('Practitioner $1,490/yr');
    expect(html).toContain('value="Court AI Pack Upgrade"');
    expect(html).toContain('name="policyIds" value="nsw-supreme-court-sc-gen-23"');
    expect(html).toContain('Scope pre-filled from link');
  });
});
