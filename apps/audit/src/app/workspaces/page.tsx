import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  IconAlertOctagon,
  IconClock,
  IconDownload,
  IconPrinter,
} from '@/components/icons';
import { PageIntro } from '@/components/layout/PageIntro';
import { ReadinessDistributionBar } from '@/components/viz/ReadinessBar';
import '@/components/workbench/workbench.css';
import { hasMinimumRole } from '@/lib/auth';
import { withDb } from '@/lib/db';
import { SUBSCRIPTION_PLANS } from '@/lib/pricing';
import { getCurrentSession } from '@/lib/session';
import {
  getJurisdictionShortLabel,
  JURISDICTIONS,
  NON_UNIVERSAL_AUDIENCES,
} from '@/lib/taxonomy';
import { listOrgMembersAndInvites } from '@/lib/team';
import { listOrgAssessments, PLAN_ASSESSMENT_LIMITS } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

type StatusFilter = 'active' | 'archived' | 'all';

const JD_COLOR_VARS: Readonly<Record<string, string>> = {
  federal: 'var(--jd-federal)',
  nsw: 'var(--jd-nsw)',
  vic: 'var(--jd-vic)',
  qld: 'var(--jd-qld)',
  wa: 'var(--jd-wa)',
  sa: 'var(--jd-sa)',
  tas: 'var(--jd-tas)',
  act: 'var(--jd-act)',
  nt: 'var(--jd-nt)',
};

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
  const subscribed = params.subscribed === '1';
  const invited = params.invited === '1';
  const alertsSaved = params.alerts_saved === '1';
  const upgradePrompt = params.upgrade === '1';
  const statusFilter = parseStatusFilter(params.status);

  const { assessments, team } = await withDb(async (query) => ({
    assessments: await listOrgAssessments(query, session.activeOrg.id),
    team: await listOrgMembersAndInvites(query, session.activeOrg.id),
  }));

  const planDef = SUBSCRIPTION_PLANS[session.activeOrg.plan];
  const assessmentLimit = PLAN_ASSESSMENT_LIMITS[session.activeOrg.plan];
  const isOwner = hasMinimumRole(session.role, 'owner');
  const canCreate = hasMinimumRole(session.role, 'contributor');

  const activeAssessments = assessments.filter((item) => item.status === 'active');
  const archivedAssessments = assessments.filter((item) => item.status === 'archived');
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

  return (
    <section>
      <PageIntro
        eyebrow={`Workspace · ${planDef.name} (${session.activeOrg.planStatus}) · Role: ${session.role}`}
        title={session.activeOrg.name}
        meta={`Signed in as ${session.user.email} · ${team.members.length}/${session.activeOrg.seatLimit} seat(s) · ${
          assessmentLimit === null
            ? `${activeAssessments.length} active assessment(s)`
            : `${activeAssessments.length}/${assessmentLimit} active assessment(s)`
        }`}
        actions={
          <form action="/api/auth/logout" method="POST">
            <button type="submit" className="btn btn-secondary btn-sm">
              Sign out
            </button>
          </form>
        }
      />

      {subscribed ? (
        <div className="audit-banner" role="status">
          Subscription checkout completed. Your workspace plan and seat allowance will reflect
          shortly.
        </div>
      ) : null}

      {invited ? (
        <div className="audit-banner" role="status">
          Workspace invitation created and emailed.
        </div>
      ) : null}

      {alertsSaved ? (
        <div className="audit-banner" role="status">
          Regulatory drift alert preferences saved.
        </div>
      ) : null}

      {upgradePrompt ? (
        <div className="audit-banner" role="status">
          Upgrading from an Audit Pack? Apply your 30-day 100% credit promotion code inside Stripe
          Checkout below.
        </div>
      ) : null}

      <div className="ws-portfolio-strip" role="region" aria-label="Organisation portfolio summary">
        <div className="ws-portfolio-cell">
          <span className="label">Active assessments</span>
          <span className="kpi-value">{activeAssessments.length}</span>
          <span className="kpi-sub">
            {assessmentLimit === null ? 'Unlimited plan' : `Limit ${assessmentLimit}`}
          </span>
        </div>
        <div className="ws-portfolio-cell">
          <span className="label">Total obligations</span>
          <span className="kpi-value">{portfolio.total}</span>
          <span className="kpi-sub">Tracked in active scope</span>
        </div>
        <div className="ws-portfolio-cell">
          <span className="label">Human-assessed</span>
          <span className="kpi-value kpi-value--evidence">{assessedPct}%</span>
          <span className="kpi-sub">
            {portfolio.assessed} of {portfolio.total}
          </span>
        </div>
        <div className="ws-portfolio-cell">
          <span className="label">Open gaps</span>
          <span className={`kpi-value ${portfolio.openGaps > 0 ? 'kpi-value--gap' : ''}`}>
            {portfolio.openGaps}
          </span>
          <span className="kpi-sub">Gap identified</span>
        </div>
        <div className="ws-portfolio-cell">
          <span className="label">Overdue items</span>
          <span className={`kpi-value ${portfolio.overdue > 0 ? 'kpi-value--drift' : ''}`}>
            {portfolio.overdue}
          </span>
          <span className="kpi-sub">Past target date</span>
        </div>
        <div className="ws-portfolio-cell">
          <span className="label">Source drifts</span>
          <span className={`kpi-value ${portfolio.drifts > 0 ? 'kpi-value--drift' : ''}`}>
            {portfolio.drifts}
          </span>
          <span className="kpi-sub">Unacknowledged</span>
        </div>
      </div>

      <div className="ws-hub-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'var(--space-3)',
            }}
          >
            <div>
              <p className="page-eyebrow">Obligation registers</p>
              <h2 className="section-title">Scoped assessments</h2>
            </div>

            <div className="ws-filter-pills" role="group" aria-label="Filter assessments by status">
              <Link
                href="/workspaces?status=active"
                className="readiness-pill"
                aria-current={statusFilter === 'active' ? 'page' : undefined}
                style={
                  statusFilter === 'active'
                    ? {
                        background: 'var(--selected-bg)',
                        color: 'var(--selected-fg)',
                        borderColor: 'var(--selected-border)',
                        textDecoration: 'none',
                      }
                    : { textDecoration: 'none' }
                }
              >
                <span>Active</span>
                <span className="readiness-pill-count">{activeAssessments.length}</span>
              </Link>
              <Link
                href="/workspaces?status=archived"
                className="readiness-pill"
                aria-current={statusFilter === 'archived' ? 'page' : undefined}
                style={
                  statusFilter === 'archived'
                    ? {
                        background: 'var(--selected-bg)',
                        color: 'var(--selected-fg)',
                        borderColor: 'var(--selected-border)',
                        textDecoration: 'none',
                      }
                    : { textDecoration: 'none' }
                }
              >
                <span>Archived</span>
                <span className="readiness-pill-count">{archivedAssessments.length}</span>
              </Link>
              <Link
                href="/workspaces?status=all"
                className="readiness-pill"
                aria-current={statusFilter === 'all' ? 'page' : undefined}
                style={
                  statusFilter === 'all'
                    ? {
                        background: 'var(--selected-bg)',
                        color: 'var(--selected-fg)',
                        borderColor: 'var(--selected-border)',
                        textDecoration: 'none',
                      }
                    : { textDecoration: 'none' }
                }
              >
                <span>All</span>
                <span className="readiness-pill-count">{assessments.length}</span>
              </Link>
            </div>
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
                  <article
                    key={assessment.id}
                    className={`ws-assessment-card ${hasDrift ? 'ws-assessment-card--drift' : ''}`}
                  >
                    <div className="ws-assessment-head">
                      <div style={{ minWidth: 0 }}>
                        <p className="page-eyebrow">
                          {assessment.status} · Catalog{' '}
                          <code>{assessment.catalogVersion.slice(0, 10)}…</code>
                        </p>
                        <Link
                          href={`/workspaces/${assessment.id}`}
                          className="ws-assessment-title-link"
                        >
                          {assessment.title}
                        </Link>
                        {assessment.matterOrSystemRef ? (
                          <p className="wb-cell-sub" style={{ marginTop: '0.2rem' }}>
                            Ref: {assessment.matterOrSystemRef}
                          </p>
                        ) : null}
                      </div>

                      <div className="ws-assessment-badges">
                        <span className="audit-badge tabular">
                          {assessment.counts.total} tracked
                        </span>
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
                      </div>
                    </div>

                    <div className="ws-assessment-badges">
                      {assessment.jurisdictions.length > 0 ? (
                        assessment.jurisdictions.map((jur) => (
                          <span key={jur} className="jd-chip">
                            <span
                              className="jd-dot"
                              style={{ background: JD_COLOR_VARS[jur] ?? 'var(--primary)' }}
                              aria-hidden="true"
                            />
                            <span>{getJurisdictionShortLabel(jur)}</span>
                          </span>
                        ))
                      ) : (
                        <span className="jd-chip">All Australian jurisdictions</span>
                      )}
                    </div>

                    <ReadinessDistributionBar
                      total={assessment.counts.total}
                      evidenceRecorded={assessment.counts.evidenceRecorded}
                      gapIdentified={assessment.counts.gapIdentified}
                      driftReviewRequired={assessment.counts.driftReviewRequired}
                      notApplicable={assessment.counts.notApplicableDocumented}
                      notAssessed={assessment.counts.notAssessed}
                      showCaption={false}
                    />

                    <div className="ws-assessment-links">
                      <Link
                        href={`/workspaces/${assessment.id}?tab=overview`}
                        className="btn btn-sm"
                      >
                        Overview
                      </Link>
                      <Link
                        href={`/workspaces/${assessment.id}?tab=tracker`}
                        className="btn btn-secondary btn-sm"
                      >
                        Tracker
                      </Link>
                      <Link
                        href={`/workspaces/${assessment.id}?tab=gaps`}
                        className="btn btn-secondary btn-sm"
                      >
                        Gaps ({assessment.counts.gapIdentified + assessment.counts.driftReviewRequired})
                      </Link>
                      <a
                        href={`/api/workspaces/assessments/${assessment.id}/export?format=html&view=executive`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-ghost btn-sm"
                      >
                        <IconPrinter size={14} />
                        <span>Board Report</span>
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
          <article className="offering-card offering-card--featured">
            <div>
              <p className="page-eyebrow">New assessment</p>
              <h2 className="section-title" style={{ marginTop: '0.25rem', marginBottom: '0.75rem' }}>
                Seed from Verified Catalog
              </h2>
              <form
                action="/api/workspaces/assessments"
                method="POST"
                className="wb-form-grid"
              >
                <label className="field">
                  <span className="label">Assessment title</span>
                  <input
                    className="input"
                    type="text"
                    name="title"
                    required
                    minLength={3}
                    maxLength={160}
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
                    placeholder="e.g. AI-GOV-2026-Q4"
                  />
                </label>

                <label className="field">
                  <span className="label">Scope template</span>
                  <select className="select" name="packKind" defaultValue="organisation_pack">
                    <option value="organisation_pack">
                      Organisation Pack (Privacy Act, Regulators, States &amp; Courts)
                    </option>
                    <option value="court_pack">
                      Court Pack (All Verified Australian Court &amp; Tribunal Practice Notes)
                    </option>
                  </select>
                </label>

                <fieldset className="ws-fieldset">
                  <legend>Jurisdictions (leave blank for all)</legend>
                  <div className="ws-check-grid">
                    {JURISDICTIONS.map((jur) => (
                      <label key={jur.key} className="ws-check-item">
                        <input type="checkbox" name="jurisdictions" value={jur.key} />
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
                        <input type="checkbox" name="audiences" value={aud.key} />
                        <span>{aud.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <button type="submit" className="btn">
                  Create Obligation Register →
                </button>
              </form>
            </div>
          </article>
        ) : null}
      </div>

      <div className="ws-admin-grid">
        <article className="offering-card">
          <div>
            <p className="page-eyebrow">Subscription &amp; Billing · AUD incl. GST</p>
            <h2 className="section-title" style={{ marginTop: '0.25rem', marginBottom: '0.5rem' }}>
              Plan: {planDef.name}
            </h2>
            <p className="wb-cell-sub" style={{ fontSize: 'var(--type-meta)', lineHeight: 1.55 }}>
              Practitioner ($149/mo · 1 seat · 3 active assessments) and Team ($449/mo · 10 seats ·
              unlimited assessments) include nightly SHA-256 regulatory drift alerts. Have a 30-day
              Audit Pack credit code? Apply it directly inside Stripe Checkout.
            </p>
          </div>
          {isOwner ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              <form action="/api/billing/checkout" method="POST">
                <input type="hidden" name="plan" value="practitioner" />
                <input type="hidden" name="interval" value="month" />
                <button type="submit" className="btn btn-sm">
                  Practitioner $149/mo
                </button>
              </form>
              <form action="/api/billing/checkout" method="POST">
                <input type="hidden" name="plan" value="team" />
                <input type="hidden" name="interval" value="month" />
                <button type="submit" className="btn btn-secondary btn-sm">
                  Team $449/mo
                </button>
              </form>
              {session.activeOrg.stripeCustomerId ? (
                <form action="/api/billing/portal" method="POST">
                  <button type="submit" className="btn btn-secondary btn-sm">
                    Manage Billing Portal
                  </button>
                </form>
              ) : null}
            </div>
          ) : (
            <p className="wb-cell-sub">
              Only workspace owners can manage subscriptions and billing.
            </p>
          )}
        </article>

        <article className="offering-card">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <div>
              <p className="page-eyebrow">
                Team ({team.members.length}/{session.activeOrg.seatLimit} seats)
              </p>
              <h2 className="section-title" style={{ marginTop: '0.25rem' }}>
                Members &amp; Roles
              </h2>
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
                Pending invites:{' '}
                {team.invites.map((inv) => `${inv.email} (${inv.role})`).join(', ')}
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
                <button type="submit" className="btn btn-secondary btn-sm">
                  Send Invitation
                </button>
              </form>
            ) : null}
          </div>
        </article>
      </div>

      {isOwner ? (
        <article className="offering-card" style={{ marginTop: 'var(--space-5)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <div>
              <p className="page-eyebrow">Automated SHA-256 drift alerts</p>
              <h2 className="section-title" style={{ marginTop: '0.25rem' }}>
                Change-Impact Digest Channels
              </h2>
              <p className="wb-cell-sub" style={{ marginTop: '0.35rem', fontSize: 'var(--type-meta)' }}>
                When Policai publishes an updated SHA-256 hash for an instrument in your active
                assessments, a Change-Impact Digest is sent to the email address and optional
                Slack/Teams HTTPS webhook below.
              </p>
            </div>
            <form
              action="/api/workspaces/alerts"
              method="POST"
              className="wb-bulk-fields"
            >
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
                Save Alert Settings
              </button>
            </form>
          </div>
        </article>
      ) : null}

      <p className="audit-notice">
        Statuses record internal audit readiness and primary-source verification only; they are not
        legal advice or automated compliance determinations.
      </p>
    </section>
  );
}
