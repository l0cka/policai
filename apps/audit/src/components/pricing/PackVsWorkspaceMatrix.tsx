import Link from 'next/link';

const MATRIX_ROWS = [
  {
    capability: 'Verified Australian obligation register',
    pack: 'Frozen SHA-256 snapshot (90-day Web Explorer + PDF, CSV, JSON, MD)',
    workspace:
      'Standing register across assessments with 5 human-owned readiness states, owners, due dates & auditor sign-off',
  },
  {
    capability: 'Private Semantic PDF/DOCX Document Review',
    pack: 'Not included',
    workspace:
      'Upload .pdf, .docx, .md, or .txt drafts; in-account Cloudflare AI + Vectorize clause triage with zero outbound customer text',
  },
  {
    capability: 'Org Custom Rules',
    pack: 'Not included',
    workspace:
      'Define internal AI policy rules (keywords, guidance, severity) checked alongside Australian statutory obligations',
  },
  {
    capability: 'AI System & Vendor Inventory',
    pack: 'Not included',
    workspace:
      'Register AI systems, vendors, risk tiers, and APP 1.7 ADM flags; link obligations & reviews with live drift impact',
  },
  {
    capability: 'Nightly SHA-256 Clause Drift Diffs',
    pack: 'Point-in-time frozen snapshot',
    workspace:
      'Automated nightly section-level Added / Modified / Removed clause diffs with email & Slack/Teams Change-Impact Digests',
  },
  {
    capability: 'Team RBAC, Audit Trail & Exports',
    pack: 'Shareable 90-day read-only link',
    workspace:
      'Viewer, Contributor, Auditor & Owner roles, immutable attestation trail, and Board Brief exports including AI systems & review findings',
  },
] as const;

export function PackVsWorkspaceMatrix({
  headingId = 'pack-vs-workspace-heading',
  showActions = true,
}: {
  headingId?: string;
  showActions?: boolean;
}) {
  return (
    <section className="landing-section" aria-labelledby={headingId}>
      <div className="landing-section-head">
        <div>
          <p className="page-eyebrow">One-off snapshot vs standing workspace</p>
          <h2 id={headingId} className="page-title">
            Audit Pack vs Live Workspace
          </h2>
        </div>
        <p className="label">100% of any Audit Pack fee credits toward a Workspace within 30 days</p>
      </div>

      <div className="sample-table-wrap">
        <table className="sample-table">
          <thead>
            <tr>
              <th>Capability</th>
              <th>One-off Audit Pack ($249 / $495)</th>
              <th>Live Workspace (Free, $149/mo, $449/mo)</th>
            </tr>
          </thead>
          <tbody>
            {MATRIX_ROWS.map((row) => (
              <tr key={row.capability}>
                <td>
                  <strong>{row.capability}</strong>
                </td>
                <td className="field-hint">{row.pack}</td>
                <td>{row.workspace}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showActions ? (
        <div className="matrix-actions">
          <Link href="/pack" className="btn btn-secondary btn-sm">
            Configure an Audit Pack
          </Link>
          <Link href="/demo" className="btn btn-sm">
            Try the Sample workspace
          </Link>
        </div>
      ) : null}
    </section>
  );
}
