import Link from 'next/link';

const TIERS = [
  {
    name: 'Court AI Readiness Pack',
    eyebrow: 'One-off pack · AUD incl. GST',
    price: '$249',
    summary:
      'All 31 Australian courts and tribunals with verified structured requirements, verbatim pinpoints, SHA-256 provenance, and control sign-off columns (PDF, CSV, JSON, Markdown).',
    href: '/pack?pack=court',
    cta: 'Preview Court Pack',
  },
  {
    name: 'Organisation AI Obligation Pack',
    eyebrow: 'One-off pack · AUD incl. GST',
    price: '$495',
    summary:
      'Tailored Federal + state scope from Policai Rule Finder covering legal force, verbatim scope quotes, and verified obligations. 100% creditable toward a subscription within 30 days.',
    href: '/pack',
    cta: 'Preview Organisation Pack',
  },
  {
    name: 'Practitioner & Team Workspaces',
    eyebrow: 'Recurring SaaS · AUD incl. GST',
    price: 'From $149/mo',
    summary:
      'Persistent obligation registers, owner & evidence mapping, immutable auditor attestation trails, and automated SHA-256 regulatory drift alerts when official instruments change.',
    href: '/pack',
    cta: 'Explore Workspace Plans',
  },
];

export default function AuditHomePage() {
  return (
    <section>
      <p className="audit-eyebrow">Australian AI audit readiness · Primary-sourced</p>
      <h1 className="audit-title">
        Turn verified Australian AI rules into audit-ready evidence.
      </h1>
      <p style={{ maxWidth: '68ch', marginBottom: '1.5rem' }}>
        Built on Policai&apos;s SHA-256-fingerprinted register of Commonwealth, state, territory, and
        court AI instruments. Generate timestamped readiness packs in minutes, track internal
        controls and attestations, and receive automatic alerts the day an official source hash
        changes.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
        <Link href="/pack" className="audit-btn">
          Build &amp; Preview an Audit Pack
        </Link>
        <Link href="/pack?pack=court" className="audit-btn audit-btn-secondary">
          Court AI Pack (31 Courts)
        </Link>
      </div>

      <div className="audit-grid">
        {TIERS.map((tier) => (
          <article key={tier.name} className="audit-card">
            <div>
              <p className="audit-eyebrow">{tier.eyebrow}</p>
              <h2 style={{ fontFamily: 'Georgia, serif', margin: '0.4rem 0' }}>{tier.name}</h2>
              <p className="audit-price">{tier.price}</p>
              <p style={{ fontSize: '0.9rem' }}>{tier.summary}</p>
            </div>
            <Link href={tier.href} className="audit-btn audit-btn-secondary">
              {tier.cta}
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}
