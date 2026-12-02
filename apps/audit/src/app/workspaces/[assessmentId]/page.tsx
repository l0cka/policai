import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { hasMinimumRole } from '@/lib/auth';
import { withDb } from '@/lib/db';
import { getCurrentSession } from '@/lib/session';
import { getOrgAssessmentDetail } from '@/lib/workspace';
import { ObligationRegister } from './obligation-register';

export const dynamic = 'force-dynamic';

export default async function AssessmentDetailPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const session = await getCurrentSession();
  if (!session) {
    redirect('/login');
  }

  const { assessmentId } = await params;
  const detail = await withDb((query) =>
    getOrgAssessmentDetail(query, {
      orgId: session.activeOrg.id,
      assessmentId,
    }),
  );

  if (!detail) {
    notFound();
  }

  return (
    <section>
      <p className="audit-eyebrow">
        <Link href="/workspaces">← Back to {session.activeOrg.name}</Link> · Pinned catalog{' '}
        <code>{detail.assessment.catalogVersion.slice(0, 12)}…</code>
      </p>
      <h1 className="audit-title">{detail.assessment.title}</h1>
      {detail.assessment.matterOrSystemRef ? (
        <p style={{ marginTop: 0, color: 'var(--ink-muted)' }}>
          Reference: {detail.assessment.matterOrSystemRef}
        </p>
      ) : null}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', margin: '1rem 0' }}>
        <a
          href={`/api/workspaces/assessments/${assessmentId}/export?format=html`}
          className="audit-btn"
        >
          Export Print-Ready HTML / PDF
        </a>
        <a
          href={`/api/workspaces/assessments/${assessmentId}/export?format=csv`}
          className="audit-btn audit-btn-secondary"
        >
          Export CSV
        </a>
        <a
          href={`/api/workspaces/assessments/${assessmentId}/export?format=md`}
          className="audit-btn audit-btn-secondary"
        >
          Export Markdown
        </a>
        <a
          href={`/api/workspaces/assessments/${assessmentId}/export?format=json`}
          className="audit-btn audit-btn-secondary"
        >
          Export JSON
        </a>
      </div>

      {detail.driftEvents.filter((ev) => !ev.acknowledgedAt).length > 0 ? (
        <div className="audit-banner" style={{ borderLeftColor: '#9e2a2b' }} role="alert">
          <strong>Regulatory drift detected:</strong>{' '}
          {detail.driftEvents.filter((ev) => !ev.acknowledgedAt).length} instrument(s) changed on
          policai.org since your last attestation. Filter by <code>drift_review_required</code>{' '}
          below to review and re-attest.
          {hasMinimumRole(session.role, 'auditor') ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.6rem' }}>
              {detail.driftEvents
                .filter((ev) => !ev.acknowledgedAt)
                .map((ev) => (
                  <form
                    key={ev.id}
                    action={`/api/workspaces/assessments/${assessmentId}/drift/${ev.id}/acknowledge`}
                    method="POST"
                  >
                    <button type="submit" className="audit-btn audit-btn-secondary">
                      Acknowledge &amp; advance {ev.policyId} ({ev.newSourceHash.slice(0, 8)}…)
                    </button>
                  </form>
                ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <ObligationRegister
        assessmentId={assessmentId}
        actorRole={session.role}
        policies={detail.catalog.policies}
        obligations={detail.catalog.obligations}
        initialResponses={detail.responses}
      />

      <section style={{ marginTop: '2.5rem' }}>
        <p className="audit-eyebrow">Immutable audit trail</p>
        <h2 style={{ fontFamily: 'Georgia, serif', margin: '0.3rem 0 0.75rem' }}>
          Recent Attestation Events
        </h2>
        {detail.attestations.length === 0 ? (
          <p style={{ fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
            No attestation changes logged yet. Every status transition records the actor, timestamp,
            note, and pinned SHA-256 source hash.
          </p>
        ) : (
          <div className="audit-table-wrap" tabIndex={0} aria-label="Attestation events">
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Obligation</th>
                  <th>Transition</th>
                  <th>Pinned SHA-256</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {detail.attestations.map((ev) => (
                  <tr key={ev.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{ev.createdAt.slice(0, 19).replace('T', ' ')}Z</td>
                    <td>{ev.actorEmail ?? 'system'}</td>
                    <td><code>{ev.obligationId}</code></td>
                    <td>
                      <code>{ev.previousStatus ?? 'none'}</code> → <code>{ev.newStatus}</code>
                    </td>
                    <td><code>{ev.sourceContentHash.slice(0, 12)}…</code></td>
                    <td>{ev.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
