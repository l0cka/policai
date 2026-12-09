import type { Metadata } from 'next';
import Link from 'next/link';
import {
  IconArrowRight,
  IconCheck,
  IconExternalLink,
  IconFileText,
  IconShield,
} from '@/components/icons';
import { BetaPreviewBanner } from '@/components/beta/BetaPreviewBanner';
import { PageIntro } from '@/components/layout/PageIntro';
import { PrintSampleButton } from '@/components/packs/PrintSampleButton';
import { getBetaAccessState } from '@/lib/beta-session';
import { fetchAuditCatalog, selectPackScope } from '@/lib/catalog';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';
import {
  getJurisdictionColorVar,
  getJurisdictionLabel,
  getLegalForceLabel,
  getModalityLabel,
} from '@/lib/taxonomy';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sample Board Brief',
  description:
    'Inspect a live, redacted Policai Audit Pack executive board brief with verified Australian AI obligations, verbatim pinpoints, and SHA-256 provenance before purchasing.',
};

const SAMPLE_INSTRUMENT_LIMIT = 4;
const SAMPLE_OBLIGATION_LIMIT = 10;

export default async function SampleBoardPackPage() {
  const betaState = await getBetaAccessState();
  let catalog = null;
  try {
    catalog = await fetchAuditCatalog();
  } catch {
    catalog = null;
  }

  const scoped = catalog
    ? selectPackScope(catalog, {
        packKind: 'organisation_pack',
        audiences: [],
        jurisdictions: [],
        policyIds: [],
      })
    : null;

  const obligationsByPolicy = new Map<string, number>();
  for (const ob of scoped?.obligations ?? []) {
    obligationsByPolicy.set(ob.policyId, (obligationsByPolicy.get(ob.policyId) ?? 0) + 1);
  }

  const samplePolicies = (scoped?.policies ?? [])
    .slice()
    .sort((a, b) => (obligationsByPolicy.get(b.id) ?? 0) - (obligationsByPolicy.get(a.id) ?? 0))
    .slice(0, SAMPLE_INSTRUMENT_LIMIT);

  const samplePolicyIds = new Set(samplePolicies.map((p) => p.id));
  const sampleObligations = (scoped?.obligations ?? [])
    .filter((ob) => samplePolicyIds.has(ob.policyId))
    .slice(0, SAMPLE_OBLIGATION_LIMIT);

  const policyTitleById = new Map(samplePolicies.map((p) => [p.id, p]));

  return (
    <div className="sample-pack-page">
      {betaState.betaLocked ? (
        <BetaPreviewBanner context="This redacted board brief preview is open to inspect during private beta. Paid pack generation opens at launch or with a beta code." />
      ) : null}
      <PageIntro
        eyebrow="Sample deliverable · Redacted live preview"
        title="Sample Executive Board Brief"
        lead="This preview renders directly from policai.org's live verified catalog so your board, GC, or procurement team can inspect the exact structure, verbatim pinpoints, and SHA-256 provenance before ordering a full Court ($249) or Organisation ($495) Audit Pack."
        actions={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <PrintSampleButton />
            {betaState.betaLocked ? (
              <Link href="/#beta-access" className="btn">
                <span>Unlock beta access</span>
                <IconArrowRight size={16} />
              </Link>
            ) : (
              <Link href="/pack" className="btn">
                <span>Configure Full Pack</span>
                <IconArrowRight size={16} />
              </Link>
            )}
          </div>
        }
      />

      <div className="audit-banner" style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
        <IconFileText size={18} style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }} />
        <div>
          <strong>Redacted preview:</strong> Showing {samplePolicies.length} of{' '}
          {scoped?.policies.length ?? 0} verified instruments and {sampleObligations.length} of{' '}
          {scoped?.obligations.length ?? 0} structured obligations. Paid packs include the full
          selected scope, interactive Web Pack Explorer (90-day hosted link), print-ready board
          brief, CSV, JSON, and Markdown exports, plus a 100% 30-day workspace upgrade credit.
        </div>
      </div>

      <article className="sample-brief-sheet">
        <header className="sample-brief-header">
          <div>
            <p className="page-eyebrow">Policai Audit · Executive Board Brief (Sample)</p>
            <h2 className="page-title" style={{ marginTop: '0.25rem' }}>
              Australian AI Regulatory Obligation Register — Sample Extract
            </h2>
          </div>
          <dl className="sample-brief-meta">
            <div>
              <dt>Prepared for</dt>
              <dd>Sample Organisation (Preview)</dd>
            </div>
            <div>
              <dt>Full live catalog</dt>
              <dd className="tabular">
                {catalog ? `${catalog.policies.length} instruments · ${catalog.obligations.length} obligations` : 'Live feed unavailable'}
              </dd>
            </div>
            <div>
              <dt>Catalog SHA-256</dt>
              <dd>
                <code>{catalog ? `${catalog.catalogVersion.slice(0, 16)}…` : 'unavailable'}</code>
              </dd>
            </div>
            <div>
              <dt>Snapshot date</dt>
              <dd className="tabular">{catalog ? catalog.generatedAt.slice(0, 10) : '—'}</dd>
            </div>
          </dl>
        </header>

        <section className="sample-brief-section" aria-labelledby="sample-instruments-heading">
          <h3 id="sample-instruments-heading" className="section-title">
            1. Sample Pinned Primary Instruments ({samplePolicies.length} of {scoped?.policies.length ?? 0})
          </h3>
          <div className="sample-table-wrap">
            <table className="sample-table">
              <thead>
                <tr>
                  <th>Instrument</th>
                  <th>Jurisdiction</th>
                  <th>Legal force</th>
                  <th>Obligations</th>
                  <th>Source SHA-256</th>
                </tr>
              </thead>
              <tbody>
                {samplePolicies.map((policy) => {
                  const scope = scoped?.scopesByPolicyId[policy.id];
                  const legalForce =
                    scope && scope.kind === 'rule' && scope.legalForce ? scope.legalForce : 'unscoped';
                  return (
                    <tr key={policy.id}>
                      <td>
                        <a
                          href={policy.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="sample-source-link"
                        >
                          <span>{policy.title}</span>
                          <IconExternalLink size={12} />
                        </a>
                      </td>
                      <td>
                        <span className="sample-jur-pill">
                          <span
                            className="landing-ledger-dot"
                            style={{ background: getJurisdictionColorVar(policy.jurisdiction) }}
                            aria-hidden="true"
                          />
                          {getJurisdictionLabel(policy.jurisdiction)}
                        </span>
                      </td>
                      <td>{getLegalForceLabel(legalForce)}</td>
                      <td className="tabular">{obligationsByPolicy.get(policy.id) ?? 0}</td>
                      <td>
                        <code>
                          {policy.sourceContentHash ? `${policy.sourceContentHash.slice(0, 12)}…` : '—'}
                        </code>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="sample-brief-section" aria-labelledby="sample-obligations-heading">
          <h3 id="sample-obligations-heading" className="section-title">
            2. Sample Structured Obligations with Verbatim Pinpoints ({sampleObligations.length} of{' '}
            {scoped?.obligations.length ?? 0})
          </h3>
          <ol className="sample-obligation-list">
            {sampleObligations.map((ob, idx) => {
              const parent = policyTitleById.get(ob.policyId);
              return (
                <li key={ob.id} className="sample-obligation-item">
                  <div className="sample-obligation-head">
                    <span className="label tabular">{String(idx + 1).padStart(2, '0')}</span>
                    <span className="audit-badge">{getModalityLabel(ob.modality)}</span>
                    {ob.source.locator ? <span className="label">{ob.source.locator}</span> : null}
                    {parent ? <span className="field-hint">{parent.title}</span> : null}
                  </div>
                  <p className="sample-obligation-summary">
                    <strong>{ob.actor}:</strong> {ob.action}
                  </p>
                  {ob.source.quote ? (
                    <blockquote className="sample-obligation-quote">“{ob.source.quote}”</blockquote>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>

        <footer className="sample-brief-footer">
          <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
            <IconShield size={16} style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }} />
            <p style={{ margin: 0 }}>{NON_LEGAL_ADVICE_NOTICE}</p>
          </div>
        </footer>
      </article>

      <section className="pricing-enterprise-card" aria-labelledby="sample-cta-heading">
        <div>
          <p className="page-eyebrow">
            {betaState.betaLocked ? 'Private beta · Early access' : 'Ready to generate your tailored pack?'}
          </p>
          <h2 id="sample-cta-heading" className="record-title">
            Unlock every instrument, CSV/JSON/Markdown export, and 90-day hosted Web Explorer
          </h2>
          <ul className="offering-features" style={{ marginTop: '0.75rem' }}>
            <li>
              <IconCheck size={15} />
              <span>
                {betaState.betaLocked
                  ? 'Full tailored packs and standing workspaces open to invited beta organisations today'
                  : 'Instant delivery after Stripe Checkout — no sales call required'}
              </span>
            </li>
            <li>
              <IconCheck size={15} />
              <span>100% of your pack fee ($249 or $495) credited toward a Workspace plan within 30 days</span>
            </li>
          </ul>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          {betaState.betaLocked ? (
            <>
              <Link href="/#beta-access" className="btn">
                <span>Enter beta access code</span>
                <IconArrowRight size={16} />
              </Link>
              <a
                href="mailto:audit@policai.org?subject=Policai%20Audit%20Private%20Beta%20Access"
                className="btn btn-secondary"
              >
                Request early access
              </a>
              <Link href="/demo" className="btn btn-ghost">
                Explore sample workspace
              </Link>
            </>
          ) : (
            <>
              <Link href="/pack" className="btn">
                <span>Organisation Pack ($495)</span>
                <IconArrowRight size={16} />
              </Link>
              <Link href="/pack?pack=court" className="btn btn-secondary">
                Court Pack ($249)
              </Link>
              <Link href="/pricing" className="btn btn-ghost">
                Compare all plans
              </Link>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
