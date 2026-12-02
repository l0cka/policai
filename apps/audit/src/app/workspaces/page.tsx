import Link from 'next/link';
import { redirect } from 'next/navigation';
import { hasMinimumRole } from '@/lib/auth';
import { withDb } from '@/lib/db';
import { SUBSCRIPTION_PLANS } from '@/lib/pricing';
import { getCurrentSession } from '@/lib/session';
import { listOrgMembersAndInvites } from '@/lib/team';
import { listOrgAssessments, PLAN_ASSESSMENT_LIMITS } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

const JURISDICTIONS = ['federal', 'nsw', 'vic', 'qld', 'wa', 'sa', 'tas', 'act', 'nt'];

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

  const [{ assessments, team }] = await Promise.all([
    withDb(async (query) => ({
      assessments: await listOrgAssessments(query, session.activeOrg.id),
      team: await listOrgMembersAndInvites(query, session.activeOrg.id),
    })),
  ]);

  const planDef = SUBSCRIPTION_PLANS[session.activeOrg.plan];
  const assessmentLimit = PLAN_ASSESSMENT_LIMITS[session.activeOrg.plan];
  const isOwner = hasMinimumRole(session.role, 'owner');
  const canCreate = hasMinimumRole(session.role, 'contributor');

  return (
    <section>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '1rem',
        }}
      >
        <div>
          <p className="audit-eyebrow">
            Workspace · {planDef.name} ({session.activeOrg.planStatus}) · Role: {session.role}
          </p>
          <h1 className="audit-title">{session.activeOrg.name}</h1>
          <p style={{ fontSize: '0.88rem', color: 'var(--ink-muted)', margin: 0 }}>
            Signed in as {session.user.email} · {team.members.length}/{session.activeOrg.seatLimit}{' '}
            seat(s) ·{' '}
            {assessmentLimit === null
              ? `${assessments.length} active assessment(s)`
              : `${assessments.length}/${assessmentLimit} active assessment(s)`}
          </p>
        </div>
        <form action="/api/auth/logout" method="POST">
          <button type="submit" className="audit-btn audit-btn-secondary">
            Sign out
          </button>
        </form>
      </div>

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

      <div className="audit-grid">
        <article className="audit-card">
          <div>
            <p className="audit-eyebrow">Active assessments</p>
            <h2 style={{ fontFamily: 'Georgia, serif', margin: '0.35rem 0 0.75rem' }}>
              Obligation Registers
            </h2>
            {assessments.length === 0 ? (
              <p style={{ fontSize: '0.9rem' }}>
                No assessments yet. Create your first obligation register using the form beside this
                panel.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: '0.9rem' }}>
                {assessments.map((assessment) => (
                  <div
                    key={assessment.id}
                    style={{
                      borderTop: '1px solid var(--rule)',
                      paddingTop: '0.75rem',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'baseline',
                        gap: '0.75rem',
                      }}
                    >
                      <Link
                        href={`/workspaces/${assessment.id}`}
                        style={{ fontWeight: 700, fontSize: '1rem' }}
                      >
                        {assessment.title}
                      </Link>
                      <span className="audit-badge">{assessment.counts.total} obligations</span>
                    </div>
                    {assessment.matterOrSystemRef ? (
                      <p style={{ fontSize: '0.82rem', margin: '0.2rem 0' }}>
                        Ref: {assessment.matterOrSystemRef}
                      </p>
                    ) : null}
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.4rem',
                        marginTop: '0.4rem',
                      }}
                    >
                      <span className="audit-badge audit-badge-ok">
                        Evidence: {assessment.counts.evidenceRecorded}
                      </span>
                      <span className="audit-badge">Gaps: {assessment.counts.gapIdentified}</span>
                      {assessment.counts.driftReviewRequired > 0 ? (
                        <span className="audit-badge audit-badge-drift">
                          Drift review: {assessment.counts.driftReviewRequired}
                        </span>
                      ) : null}
                      <span className="audit-badge">
                        Unassessed: {assessment.counts.notAssessed}
                      </span>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.75rem',
                        marginTop: '0.5rem',
                        fontSize: '0.82rem',
                      }}
                    >
                      <Link href={`/workspaces/${assessment.id}`}>Open register →</Link>
                      <a href={`/api/workspaces/assessments/${assessment.id}/export?format=html`}>
                        Export HTML/PDF
                      </a>
                      <a href={`/api/workspaces/assessments/${assessment.id}/export?format=csv`}>
                        CSV
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </article>

        {canCreate ? (
          <article className="audit-card">
            <div>
              <p className="audit-eyebrow">New assessment</p>
              <h2 style={{ fontFamily: 'Georgia, serif', margin: '0.35rem 0 0.75rem' }}>
                Seed from Verified Catalog
              </h2>
              <form
                action="/api/workspaces/assessments"
                method="POST"
                style={{ display: 'grid', gap: '0.85rem' }}
              >
                <label className="audit-label">
                  <span>Assessment title</span>
                  <input
                    className="audit-input"
                    type="text"
                    name="title"
                    required
                    minLength={3}
                    maxLength={160}
                    placeholder="e.g. Federal & NSW Court AI Practice Note Audit 2026"
                  />
                </label>
                <label className="audit-label">
                  <span>Matter or AI system reference (optional)</span>
                  <input
                    className="audit-input"
                    type="text"
                    name="matterOrSystemRef"
                    maxLength={120}
                    placeholder="e.g. Litigation GenAI Policy v1.4"
                  />
                </label>
                <label className="audit-label">
                  <span>Scope template</span>
                  <select className="audit-select" name="packKind" defaultValue="organisation_pack">
                    <option value="organisation_pack">
                      Organisation AI Obligation Scope (Privacy Act, DTA, States, Courts)
                    </option>
                    <option value="court_pack">
                      Court AI Readiness Scope (All 31 Australian Courts &amp; Tribunals)
                    </option>
                  </select>
                </label>
                <fieldset style={{ border: '1px solid var(--rule)', padding: '0.65rem' }}>
                  <legend style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                    Jurisdictions (leave blank for all)
                  </legend>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                    {JURISDICTIONS.map((jur) => (
                      <label
                        key={jur}
                        style={{ display: 'inline-flex', gap: '0.3rem', fontSize: '0.82rem' }}
                      >
                        <input type="checkbox" name="jurisdictions" value={jur} />
                        <span>{jur.toUpperCase()}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <button type="submit" className="audit-btn">
                  Create Obligation Register →
                </button>
              </form>
            </div>
          </article>
        ) : null}
      </div>

      <div className="audit-grid">
        <article className="audit-card">
          <div>
            <p className="audit-eyebrow">Subscription &amp; Billing · AUD incl. GST</p>
            <h2 style={{ fontFamily: 'Georgia, serif', margin: '0.35rem 0 0.75rem' }}>
              Plan: {planDef.name}
            </h2>
            <p style={{ fontSize: '0.88rem' }}>
              Practitioner ($149/mo · 1 seat · 3 active assessments) and Team ($449/mo · 10 seats ·
              unlimited assessments) include ongoing SHA-256 regulatory drift alerts. Have a 30-day
              Audit Pack credit code? Apply it directly inside Stripe Checkout.
            </p>
          </div>
          {isOwner ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
              <form action="/api/billing/checkout" method="POST">
                <input type="hidden" name="plan" value="practitioner" />
                <input type="hidden" name="interval" value="month" />
                <button type="submit" className="audit-btn">
                  Practitioner $149/mo
                </button>
              </form>
              <form action="/api/billing/checkout" method="POST">
                <input type="hidden" name="plan" value="team" />
                <input type="hidden" name="interval" value="month" />
                <button type="submit" className="audit-btn audit-btn-secondary">
                  Team $449/mo
                </button>
              </form>
              {session.activeOrg.stripeCustomerId ? (
                <form action="/api/billing/portal" method="POST">
                  <button type="submit" className="audit-btn audit-btn-secondary">
                    Manage Billing Portal
                  </button>
                </form>
              ) : null}
            </div>
          ) : (
            <p style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', margin: 0 }}>
              Only workspace owners can manage subscriptions and billing.
            </p>
          )}
        </article>

        <article className="audit-card">
          <div>
            <p className="audit-eyebrow">
              Team ({team.members.length}/{session.activeOrg.seatLimit} seats)
            </p>
            <h2 style={{ fontFamily: 'Georgia, serif', margin: '0.35rem 0 0.75rem' }}>
              Members &amp; Roles
            </h2>
            <ul style={{ paddingLeft: '1.1rem', fontSize: '0.88rem', margin: '0 0 1rem' }}>
              {team.members.map((member) => (
                <li key={member.userId}>
                  {member.email} — <code>{member.role}</code>
                </li>
              ))}
            </ul>
            {team.invites.length > 0 ? (
              <p style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                Pending invites: {team.invites.map((inv) => `${inv.email} (${inv.role})`).join(', ')}
              </p>
            ) : null}
            {isOwner ? (
              <form
                action="/api/workspaces/team"
                method="POST"
                style={{ display: 'grid', gap: '0.65rem', marginTop: '0.75rem' }}
              >
                <label className="audit-label">
                  <span>Invite colleague by email</span>
                  <input
                    className="audit-input"
                    type="email"
                    name="email"
                    required
                    placeholder="colleague@organisation.com.au"
                  />
                </label>
                <label className="audit-label">
                  <span>Role</span>
                  <select className="audit-select" name="role" defaultValue="auditor">
                    <option value="auditor">Auditor (can sign off attestations)</option>
                    <option value="contributor">Contributor (can edit controls &amp; evidence)</option>
                    <option value="viewer">Viewer (read-only &amp; export)</option>
                    <option value="owner">Owner (billing &amp; team management)</option>
                  </select>
                </label>
                <button type="submit" className="audit-btn audit-btn-secondary">
                  Send Invitation
                </button>
              </form>
            ) : null}
          </div>
        </article>
      </div>

      {isOwner ? (
        <article className="audit-card" style={{ marginTop: '1.25rem' }}>
          <div>
            <p className="audit-eyebrow">Automated SHA-256 drift alerts</p>
            <h2 style={{ fontFamily: 'Georgia, serif', margin: '0.35rem 0 0.75rem' }}>
              Change-Impact Digest Channels
            </h2>
            <p style={{ fontSize: '0.88rem' }}>
              When Policai publishes an updated SHA-256 hash for an instrument in your active
              assessments, we send a single Change-Impact Digest to the email address and optional
              Slack/Teams HTTPS webhook below.
            </p>
            <form
              action="/api/workspaces/alerts"
              method="POST"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '0.75rem',
                alignItems: 'end',
              }}
            >
              <label className="audit-label">
                <span>Digest email (defaults to workspace owner)</span>
                <input
                  className="audit-input"
                  type="email"
                  name="driftAlertEmail"
                  placeholder="compliance@organisation.com.au"
                />
              </label>
              <label className="audit-label">
                <span>Slack / Teams webhook URL (optional, HTTPS only)</span>
                <input
                  className="audit-input"
                  type="url"
                  name="driftWebhookUrl"
                  placeholder="https://hooks.slack.com/services/..."
                />
              </label>
              <button type="submit" className="audit-btn audit-btn-secondary">
                Save Alert Settings
              </button>
            </form>
          </div>
        </article>
      ) : null}
    </section>
  );
}
