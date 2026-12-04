import Link from 'next/link';
import { IconAlertOctagon, IconClock, IconDownload, IconPrinter } from '@/components/icons';
import { PageBar } from '@/components/layout/PageBar';
import { CollectionNotice } from '@/components/legal/LegalConsent';
import { CustomRulesPanel } from '@/components/review/CustomRulesPanel';
import { ReadinessDistributionBar } from '@/components/viz/ReadinessBar';
import { WorkspaceBillingForm } from '@/components/workspace/WorkspaceBillingForm';
import '@/components/workbench/workbench.css';
import type { SessionContext } from '@/lib/auth';
import { SUBSCRIPTION_PLANS, type PackKind } from '@/lib/pricing';
import type { OrgCustomRule } from '@/lib/review-types';
import { hasMinimumRole } from '@/lib/roles';
import {
  getJurisdictionColorVar,
  getJurisdictionShortLabel,
  JURISDICTIONS,
  NON_UNIVERSAL_AUDIENCES,
} from '@/lib/taxonomy';
import type { OrgInviteSummary, OrgMemberSummary } from '@/lib/team';
import { PLAN_ASSESSMENT_LIMITS, type AssessmentSummary } from '@/lib/workspace';

export type StatusFilter = 'active' | 'archived' | 'all';

export interface WorkspaceHubNotices {
  subscribed: boolean;
  invited: boolean;
  alertsSaved: boolean;
  upgradePrompt: boolean;
}

export interface WorkspaceAssessmentDraft {
  title?: string;
  matterOrSystemRef?: string;
  packKind?: PackKind;
  jurisdictions?: readonly string[];
  audiences?: readonly string[];
  policyIds?: readonly string[];
}

export interface WorkspaceBillingSelection {
  plan?: 'practitioner' | 'team' | null;
  interval?: 'month' | 'year';
}

export interface WorkspaceHubProps {
  session: Pick<SessionContext, 'user' | 'activeOrg' | 'role'>;
  assessments: readonly AssessmentSummary[];
  team: { members: readonly OrgMemberSummary[]; invites: readonly OrgInviteSummary[] };
  customRules?: readonly OrgCustomRule[];
  statusFilter: StatusFilter;
  notices: WorkspaceHubNotices;
  initialAssessmentDraft?: WorkspaceAssessmentDraft | null;
  initialBilling?: WorkspaceBillingSelection | null;
}

const FILTERS: ReadonlyArray<{ key: StatusFilter; label: string }> = [
  { key: 'active', label: 'Active' },
  { key: 'archived', label: 'Archived' },
  { key: 'all', label: 'All' },
];

export function WorkspaceHub({
  session,
  assessments,
  team,
  customRules = [],
  statusFilter,
  notices,
  initialAssessmentDraft = null,
  initialBilling = null,
}: WorkspaceHubProps) {
  const draftJurisdictions = new Set(initialAssessmentDraft?.jurisdictions ?? []);
  const draftAudiences = new Set(initialAssessmentDraft?.audiences ?? []);
  const draftPolicyIds = initialAssessmentDraft?.policyIds ?? [];
  const hasPrefilledScope = Boolean(
    initialAssessmentDraft?.title ||
      initialAssessmentDraft?.matterOrSystemRef ||
      initialAssessmentDraft?.packKind === 'court_pack' ||
      draftJurisdictions.size > 0 ||
      draftAudiences.size > 0 ||
      draftPolicyIds.length > 0,
  );
  const org = session.activeOrg;
  const planDef = SUBSCRIPTION_PLANS[org.plan];
  const assessmentLimit = PLAN_ASSESSMENT_LIMITS[org.plan];
  const isOwner = hasMinimumRole(session.role, 'owner');
  const canCreate = hasMinimumRole(session.role, 'contributor');
  const canDeleteRules = hasMinimumRole(session.role, 'auditor');

  const activeAssessments = assessments.filter((item) => item.status === 'active');
  const archivedAssessments = assessments.filter((item) => item.status === 'archived');
  const filterCounts: Record<StatusFilter, number> = {
    active: activeAssessments.length,
    archived: archivedAssessments.length,
    all: assessments.length,
  };
  const visibleAssessments =
    statusFilter === 'all'
      ? assessments
      : statusFilter === 'archived'
        ? archivedAssessments
        : activeAssessments;

  const portfolio = activeAssessments.reduce(
    (acc, item) => {
      acc.total += item.counts.total;
      acc.assessed +=
        item.counts.evidenceRecorded +
        item.counts.gapIdentified +
        item.counts.notApplicableDocumented;
      acc.openGaps += item.counts.gapIdentified;
      acc.overdue += item.counts.overdueGaps;
      acc.drifts += item.counts.unacknowledgedDrifts;
      return acc;
    },
    { total: 0, assessed: 0, openGaps: 0, overdue: 0, drifts: 0 },
  );
  const assessedPct =
    portfolio.total > 0 ? Math.round((portfolio.assessed / portfolio.total) * 100) : 0;

  const stats = [
    {
      label: 'Active assessments',
      value: String(activeAssessments.length),
      sub: assessmentLimit === null ? 'Unlimited plan' : `Limit ${assessmentLimit}`,
      tone: '',
    },
    { label: 'Total obligations', value: String(portfolio.total), sub: 'Tracked in active scope', tone: '' },
    {
      label: 'Human-assessed',
      value: `${assessedPct}%`,
      sub: `${portfolio.assessed} of ${portfolio.total}`,
      tone: 'evidence',
    },
    {
      label: 'Open gaps',
      value: String(portfolio.openGaps),
      sub: 'Gap identified',
      tone: portfolio.openGaps > 0 ? 'gap' : '',
    },
    {
      label: 'Overdue items',
      value: String(portfolio.overdue),
      sub: 'Past target date',
      tone: portfolio.overdue > 0 ? 'drift' : '',
    },
    {
      label: 'Source drifts',
      value: String(portfolio.drifts),
      sub: 'Unacknowledged',
      tone: portfolio.drifts > 0 ? 'drift' : '',
    },
  ];

  return (
    <section className="ws-hub">
      <PageBar
        title={org.name}
        count={`${planDef.name} (${org.planStatus}) · Role: ${session.role}`}
        actions={
          <div className="segmented" role="group" aria-label="Filter assessments by status">
            {FILTERS.map((filter) => (
              <Link
                key={filter.key}
                href={`/workspaces?status=${filter.key}`}
                className="segmented-item"
                aria-current={statusFilter === filter.key ? 'page' : undefined}
              >
                <span>{filter.label}</span>
                <span className="segmented-count">{filterCounts[filter.key]}</span>
              </Link>
            ))}
          </div>
        }
      />

      {notices.subscribed ? (
        <div className="audit-banner app-flash" role="status">
          Subscription checkout completed. Your workspace plan and seat allowance will reflect
          shortly.
        </div>
      ) : null}

      {notices.invited ? (
        <div className="audit-banner app-flash" role="status">
          Workspace invitation created and emailed.
        </div>
      ) : null}

      {notices.alertsSaved ? (
        <div className="audit-banner app-flash" role="status">
          Regulatory drift alert preferences saved.
        </div>
      ) : null}

      {notices.upgradePrompt ? (
        <div className="audit-banner app-flash" role="status">
          Upgrading from an Audit Pack? Apply your 30-day 100% credit promotion code inside Stripe
          Checkout below.
        </div>
      ) : null}

      <div className="ws-stats" role="region" aria-label="Organisation portfolio summary">
        <dl className="ws-stats-list">
          {stats.map((stat) => (
            <div key={stat.label} className="ws-stat">
              <dt>{stat.label}</dt>
              <dd className={stat.tone ? `ws-stat-value ws-stat-value--${stat.tone}` : 'ws-stat-value'}>
                {stat.value}
              </dd>
              <dd className="ws-stat-sub">{stat.sub}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="ws-split">
        <div className="ws-list">
          <div className="ws-list-head">
            <h2 className="section-title">Scoped assessments</h2>
            <p className="page-bar-count">
              Signed in as {session.user.email} · {team.members.length}/{org.seatLimit} seat(s) ·{' '}
              {assessmentLimit === null
                ? `${activeAssessments.length} active assessment(s)`
                : `${activeAssessments.length}/${assessmentLimit} active assessment(s)`}
            </p>
          </div>

          {visibleAssessments.length === 0 ? (
            <div className="ws-empty-state">
              {statusFilter === 'archived'
                ? 'No archived assessments in this workspace.'
                : 'No active assessments yet. Seed your first obligation register using the scope form.'}
            </div>
          ) : (
            <div className="ws-assessment-list">
              {visibleAssessments.map((assessment) => {
                const hasDrift = assessment.counts.unacknowledgedDrifts > 0;
                const hasOverdue = assessment.counts.overdueGaps > 0;

                return (
                  <article key={assessment.id} className="ws-row">
                    <div className="ws-row-line">
                      <span
                        className={`status-dot status-dot--${hasDrift ? 'drift' : assessment.status}`}
                        aria-hidden="true"
                      />
                      <Link href={`/workspaces/${assessment.id}`} className="ws-row-title">
                        {assessment.title}
                      </Link>
                      <span className="ws-row-badges">
                        <span className="audit-badge tabular">{assessment.counts.total} tracked</span>
                        {hasDrift ? (
                          <span className="audit-badge audit-badge-drift tabular">
                            <IconAlertOctagon size={12} />
                            <span>{assessment.counts.unacknowledgedDrifts} drift</span>
                          </span>
                        ) : null}
                        {hasOverdue ? (
                          <span className="audit-badge audit-badge-drift tabular">
                            <IconClock size={12} />
                            <span>{assessment.counts.overdueGaps} overdue</span>
                          </span>
                        ) : null}
                      </span>
                    </div>

                    <p className="ws-row-meta">
                      <span>{assessment.status === 'archived' ? 'Archived' : 'Active'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Catalog <code>{assessment.catalogVersion.slice(0, 10)}…</code>
                      </span>
                      {assessment.matterOrSystemRef ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Ref: {assessment.matterOrSystemRef}</span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      {assessment.jurisdictions.length > 0 ? (
                        assessment.jurisdictions.map((jur) => (
                          <span key={jur} className="jd-chip">
                            <span
                              className="jd-dot"
                              style={{ background: getJurisdictionColorVar(jur) }}
                              aria-hidden="true"
                            />
                            <span>{getJurisdictionShortLabel(jur)}</span>
                          </span>
                        ))
                      ) : (
                        <span className="jd-chip">All Australian jurisdictions</span>
                      )}
                    </p>

                    <ReadinessDistributionBar
                      total={assessment.counts.total}
                      evidenceRecorded={assessment.counts.evidenceRecorded}
                      gapIdentified={assessment.counts.gapIdentified}
                      driftReviewRequired={assessment.counts.driftReviewRequired}
                      notApplicable={assessment.counts.notApplicableDocumented}
                      notAssessed={assessment.counts.notAssessed}
                      showCaption={false}
                      className="ws-row-readiness"
                    />

                    <div className="ws-row-links">
                      <Link href={`/workspaces/${assessment.id}?tab=overview`} className="btn btn-secondary btn-sm">
                        Overview
                      </Link>
                      <Link href={`/workspaces/${assessment.id}?tab=tracker`} className="btn btn-secondary btn-sm">
                        Tracker
                      </Link>
                      <Link href={`/workspaces/${assessment.id}?tab=gaps`} className="btn btn-secondary btn-sm">
                        Gaps ({assessment.counts.gapIdentified + assessment.counts.driftReviewRequired})
                      </Link>
                      <a
                        href={`/api/workspaces/assessments/${assessment.id}/export?format=html&view=executive`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-ghost btn-sm"
                      >
                        <IconPrinter size={14} />
                        <span>Board report</span>
                      </a>
                      <a
                        href={`/api/workspaces/assessments/${assessment.id}/export?format=csv`}
                        className="btn btn-ghost btn-sm"
                      >
                        <IconDownload size={14} />
                        <span>CSV</span>
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {canCreate ? (
          <aside className="ws-side" aria-labelledby="new-assessment-heading">
            <h2 id="new-assessment-heading" className="section-title">
              Seed from verified catalog
            </h2>
            <p className="page-bar-count">New assessment</p>
            {hasPrefilledScope ? (
              <div className="audit-banner" role="status" style={{ marginBlock: 'var(--space-2) 0' }}>
                Scope pre-filled from link
                {draftPolicyIds.length > 0
                  ? ` (${draftPolicyIds.length} pinned instrument${draftPolicyIds.length === 1 ? '' : 's'})`
                  : ''}
                . Review or adjust before creating your register.
              </div>
            ) : null}
            <form action="/api/workspaces/assessments" method="POST" className="wb-form-grid">
              {draftPolicyIds.length > 0 ? (
                <input type="hidden" name="policyIds" value={draftPolicyIds.join(',')} />
              ) : null}
              <label className="field">
                <span className="label">Assessment title</span>
                <input
                  className="input"
                  type="text"
                  name="title"
                  required
                  minLength={3}
                  maxLength={160}
                  defaultValue={initialAssessmentDraft?.title ?? ''}
                  placeholder="e.g. FY2026 Enterprise AI Governance Readiness"
                />
              </label>

              <label className="field">
                <span className="label">Matter or AI system reference (optional)</span>
                <input
                  className="input"
                  type="text"
                  name="matterOrSystemRef"
                  maxLength={120}
                  defaultValue={initialAssessmentDraft?.matterOrSystemRef ?? ''}
                  placeholder="e.g. AI-GOV-2026-Q4"
                />
              </label>

              <label className="field">
                <span className="label">Scope template</span>
                <select
                  className="select"
                  name="packKind"
                  defaultValue={initialAssessmentDraft?.packKind ?? 'organisation_pack'}
                >
                  <option value="organisation_pack">
                    Organisation Pack (Privacy Act, Regulators, States &amp; Courts)
                  </option>
                  <option value="court_pack">
                    Court pack (all verified Australian court and tribunal practice notes)
                  </option>
                </select>
              </label>

              <fieldset className="ws-fieldset">
                <legend>Jurisdictions (leave blank for all)</legend>
                <div className="ws-check-grid">
                  {JURISDICTIONS.map((jur) => (
                    <label key={jur.key} className="ws-check-item">
                      <input
                        type="checkbox"
                        name="jurisdictions"
                        value={jur.key}
                        defaultChecked={draftJurisdictions.has(jur.key)}
                      />
                      <span>{jur.shortLabel}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="ws-fieldset">
                <legend>Applicable audiences (optional)</legend>
                <div className="ws-check-grid ws-check-grid--wide">
                  {NON_UNIVERSAL_AUDIENCES.map((aud) => (
                    <label key={aud.key} className="ws-check-item">
                      <input
                        type="checkbox"
                        name="audiences"
                        value={aud.key}
                        defaultChecked={draftAudiences.has(aud.key)}
                      />
                      <span>{aud.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <button type="submit" className="btn">
                Create obligation register
              </button>
            </form>
          </aside>
        ) : null}
      </div>

      <div className="ws-settings">
        <section className="ws-setting" aria-labelledby="billing-heading">
          <div className="ws-setting-head">
            <h2 id="billing-heading" className="section-title">
              Plan: {planDef.name}
            </h2>
            <p className="page-bar-count">Subscription and billing, AUD, no GST charged</p>
          </div>
          <p className="field-hint">
            Practitioner ($149/mo or $1,490/yr · 1 seat · 5 active assessments) and Team ($449/mo or
            $4,490/yr · 10 seats · 25 active assessments) include nightly SHA-256 regulatory drift
            alerts. Annual plans include 2 months free. Have a 30-day Audit Pack credit code? Apply
            it directly inside Stripe Checkout.
          </p>
          {isOwner ? (
            <div className="ws-setting-actions">
              <WorkspaceBillingForm
                initialPlan={initialBilling?.plan ?? null}
                initialInterval={initialBilling?.interval ?? 'month'}
              />
              {org.stripeCustomerId ? (
                <form action="/api/billing/portal" method="POST">
                  <button type="submit" className="btn btn-secondary btn-sm">
                    Manage billing
                  </button>
                </form>
              ) : null}
            </div>
          ) : (
            <p className="wb-cell-sub">Only workspace owners can manage subscriptions and billing.</p>
          )}
        </section>

        <section className="ws-setting" aria-labelledby="team-heading">
          <div className="ws-setting-head">
            <h2 id="team-heading" className="section-title">
              Members and roles
            </h2>
            <p className="page-bar-count">
              Team ({team.members.length}/{org.seatLimit} seats)
            </p>
          </div>

          <ul className="ws-member-list">
            {team.members.map((member) => (
              <li key={member.userId} className="ws-member-row">
                <span>{member.email}</span>
                <span className="audit-badge">{member.role}</span>
              </li>
            ))}
          </ul>

          {team.invites.length > 0 ? (
            <p className="wb-cell-sub">
              Pending invites: {team.invites.map((inv) => `${inv.email} (${inv.role})`).join(', ')}
            </p>
          ) : null}

          {isOwner ? (
            <form action="/api/workspaces/team" method="POST" className="wb-form-grid">
              <div className="wb-form-row-2">
                <label className="field">
                  <span className="label">Invite colleague</span>
                  <input
                    className="input"
                    type="email"
                    name="email"
                    required
                    placeholder="colleague@organisation.com.au"
                  />
                </label>
                <label className="field">
                  <span className="label">Role</span>
                  <select className="select" name="role" defaultValue="auditor">
                    <option value="auditor">Auditor (attest &amp; clear drift)</option>
                    <option value="contributor">Contributor (edit controls)</option>
                    <option value="viewer">Viewer (read-only &amp; export)</option>
                    <option value="owner">Owner (billing &amp; team)</option>
                  </select>
                </label>
              </div>
              <CollectionNotice purpose="send your colleague a workspace invitation" />
              <div className="ws-setting-actions">
                <button type="submit" className="btn btn-secondary btn-sm">
                  Send invitation
                </button>
              </div>
            </form>
          ) : null}
        </section>

        {isOwner ? (
          <section className="ws-setting ws-setting--wide" aria-labelledby="alerts-heading">
            <div className="ws-setting-head">
              <h2 id="alerts-heading" className="section-title">
                Change-impact digest channels
              </h2>
              <p className="page-bar-count">Automated SHA-256 drift alerts</p>
            </div>
            <p className="field-hint">
              When Policai publishes an updated SHA-256 hash for an instrument in your active
              assessments, a Change-Impact Digest is sent to the email address and optional
              Slack/Teams HTTPS webhook below.
            </p>
            <form action="/api/workspaces/alerts" method="POST" className="wb-bulk-fields">
              <label className="field">
                <span className="label">Digest email (defaults to owner)</span>
                <input
                  className="input"
                  type="email"
                  name="driftAlertEmail"
                  placeholder="compliance@organisation.com.au"
                />
              </label>
              <label className="field">
                <span className="label">Slack / Teams webhook URL (HTTPS only)</span>
                <input
                  className="input"
                  type="url"
                  name="driftWebhookUrl"
                  placeholder="https://hooks.slack.com/services/..."
                />
              </label>
              <button type="submit" className="btn btn-secondary">
                Save alert settings
              </button>
            </form>
          </section>
        ) : null}

        <div id="custom-rules" className="ws-setting ws-setting--wide">
          <CustomRulesPanel
            mode="workspace"
            canEdit={canCreate}
            canDelete={canDeleteRules}
            initialRules={customRules}
          />
        </div>
      </div>

      <p className="audit-notice ws-notice">
        Statuses record internal audit readiness and primary-source verification only; they are not
        legal advice or automated compliance determinations.
      </p>
    </section>
  );
}
