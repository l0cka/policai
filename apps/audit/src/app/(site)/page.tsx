import Link from 'next/link';
import { BetaComingSoonView } from '@/components/beta/BetaComingSoonView';
import { PageBar } from '@/components/layout/PageBar';
import { PackVsWorkspaceMatrix } from '@/components/pricing/PackVsWorkspaceMatrix';
import { AuditEditorialShowcase, ProvenanceDriftDiagram } from '@/components/visuals/AuditVisuals';
import { sanitizeBetaRedirectPath } from '@/lib/beta-gate';
import { getBetaAccessState } from '@/lib/beta-session';
import { fetchAuditCatalog, type AuditCatalog } from '@/lib/catalog';
import { PACK_PRODUCTS, SUBSCRIPTION_PLANS } from '@/lib/pricing';
import { buildSamplePreview, type SamplePreviewStatus } from '@/lib/sample-preview';
import { getJurisdictionLabel, getReadinessStatusLabel } from '@/lib/taxonomy';

export const dynamic = 'force-dynamic';

const STATUS_TONE: Record<SamplePreviewStatus, string> = {
  drift_review_required: 'drift',
  gap_identified: 'gap',
  evidence_recorded: 'evidence',
  not_assessed: 'unassessed',
};

const audFormat = new Intl.NumberFormat('en-AU', {
  style: 'currency',
  currency: 'AUD',
  maximumFractionDigits: 0,
});

function formatAud(cents: number): string {
  return audFormat.format(cents / 100);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function catalogSummary(catalog: AuditCatalog | null): string | null {
  if (!catalog || catalog.policies.length === 0) return null;
  const jurisdictions = new Set(catalog.policies.map((policy) => policy.jurisdiction.toLowerCase()));
  return [
    plural(catalog.policies.length, 'instrument', 'instruments'),
    plural(catalog.obligations.length, 'obligation', 'obligations'),
    plural(jurisdictions.size, 'jurisdiction', 'jurisdictions'),
  ].join(', ');
}

const packPrices = [PACK_PRODUCTS.court_pack, PACK_PRODUCTS.organisation_pack]
  .map((pack) => pack.amountCentsAud)
  .sort((a, b) => a - b)
  .map(formatAud)
  .join(' or ');

const workspaceFrom = SUBSCRIPTION_PLANS.practitioner.monthlyCentsAud ?? 0;

const PLANS = [
  {
    name: 'Sample workspace',
    detail: 'A fictional organisation mapped to real instruments. Edits stay in your browser.',
    price: 'Free',
    href: '/demo',
    action: 'Open the sample',
    more: null,
  },
  {
    name: 'One-off audit pack',
    detail:
      'A pinned snapshot as a board brief, CSV, JSON and Markdown, with a web explorer for 90 days.',
    price: packPrices,
    href: '/pack',
    action: 'Build a pack',
    more: { href: '/pack/sample', label: 'See a sample board brief' },
  },
  {
    name: 'Workspace',
    detail: 'A standing register with owners, attestations and daily source checks.',
    price: `From ${formatAud(workspaceFrom)} a month`,
    href: '/pricing',
    action: 'Compare plans',
    more: null,
  },
] as const;

export default async function AuditHomePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [betaState, params] = await Promise.all([
    getBetaAccessState(),
    searchParams ?? Promise.resolve<Record<string, string | string[] | undefined>>({}),
  ]);

  let catalog: AuditCatalog | null = null;
  try {
    catalog = await fetchAuditCatalog();
  } catch {
    catalog = null;
  }

  const summary = catalogSummary(catalog);
  const preview = buildSamplePreview(catalog);

  if (betaState.betaLocked) {
    const betaRequired = params.beta === 'required';
    const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
    const rawError = Array.isArray(params.betaError) ? params.betaError[0] : params.betaError;
    return (
      <BetaComingSoonView
        summary={summary}
        preview={preview}
        betaRequired={betaRequired}
        nextPath={sanitizeBetaRedirectPath(rawNext)}
        betaError={rawError ?? null}
      />
    );
  }

  const tiles = [
    { label: 'Evidence recorded', value: preview.evidenceRecorded, tone: 'evidence' },
    { label: 'Open gaps', value: preview.gapIdentified, tone: 'gap' },
    { label: 'Drift review', value: preview.driftReviewRequired, tone: 'drift' },
    { label: 'Not assessed', value: preview.notAssessed, tone: 'unassessed' },
  ];

  return (
    <div className="home">
      <PageBar title="Overview" count={summary ?? undefined} />

      <section className="home-hero" aria-labelledby="home-headline">
        <div className="home-hero-copy">
          <h2 id="home-headline" className="home-headline">
            Turn verified Australian AI rules into audit-ready evidence.
          </h2>
          <p className="home-lead">
            Each obligation is quoted from its official source and pinned to a fingerprint of that
            source. When the source changes, the affected rows are flagged for review.
          </p>
          <div className="home-actions">
            <Link href="/demo" className="btn btn-lg">
              Open the sample workspace
            </Link>
            <Link href="/pack" className="btn btn-secondary btn-lg">
              Build an audit pack
            </Link>
          </div>
          <p className="home-boundary">
            Record-keeping, not legal advice. No account needed for the sample.
          </p>
        </div>

        <section className="sample-preview" aria-labelledby="sample-preview-title">
          <div className="sample-preview-head">
            <h3 id="sample-preview-title" className="sample-preview-title">
              Sample workspace
            </h3>
            <span className="sample-preview-count">
              {plural(preview.itemCount, 'tracked item', 'tracked items')},{' '}
              {plural(preview.instrumentCount, 'instrument', 'instruments')}
            </span>
          </div>
          <dl className="sample-preview-tiles">
            {tiles.map((tile) => (
              <div key={tile.label} className="sample-preview-tile">
                <dt>{tile.label}</dt>
                <dd className={`sample-preview-value sample-tone--${tile.tone}`}>{tile.value}</dd>
              </div>
            ))}
          </dl>
          <ul className="sample-preview-rows">
            {preview.rows.map((row) => (
              <li key={row.policyId} className="sample-preview-row">
                <span className="sample-preview-row-main">
                  <span className="sample-preview-row-title">{row.title}</span>
                  <span className="sample-preview-row-meta">
                    {getJurisdictionLabel(row.jurisdiction)},{' '}
                    {plural(row.itemCount, 'tracked item', 'tracked items')}
                  </span>
                </span>
                <span className={`sample-preview-status sample-tone--${STATUS_TONE[row.status]}`}>
                  {getReadinessStatusLabel(row.status)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </section>

      <section className="audit-visual-band" aria-label="Evidence pack and provenance workflow">
        <AuditEditorialShowcase />
        <ProvenanceDriftDiagram />
      </section>

      <section className="home-plans" aria-labelledby="home-plans-title">
        <h2 id="home-plans-title" className="home-plans-title">
          Three ways to use it
        </h2>
        <ul className="plan-list">
          {PLANS.map((plan) => (
            <li key={plan.name} className="plan-row">
              <div className="plan-copy">
                <h3 className="plan-name">{plan.name}</h3>
                <p className="plan-detail">
                  {plan.detail}
                  {plan.more ? (
                    <>
                      {' '}
                      <Link href={plan.more.href}>{plan.more.label}</Link>
                    </>
                  ) : null}
                </p>
              </div>
              <span className="plan-price tabular">{plan.price}</span>
              <Link href={plan.href} className="btn btn-secondary">
                {plan.action}
              </Link>
            </li>
          ))}
        </ul>
        <p className="home-plans-note">Prices in Australian dollars. No GST is charged: Tideflow Pty Ltd is not registered for GST.</p>
      </section>

      <div className="home-matrix-wrap">
        <PackVsWorkspaceMatrix headingId="home-pack-vs-workspace-heading" showActions={false} />
      </div>
    </div>
  );
}
