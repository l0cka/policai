import Link from 'next/link';
import {
  IconArrowRight,
  IconCheck,
  IconFileText,
  IconRefreshCw,
  IconScale,
  IconShield,
} from '@/components/icons';
import {
  AustraliaReadinessMap,
  type JurisdictionMapStat,
} from '@/components/viz/AustraliaReadinessMap';
import { AUSTRALIA_JURISDICTION_ORDER } from '@/lib/australia-map-paths';
import { fetchAuditCatalog, type AuditCatalog } from '@/lib/catalog';
import {
  getJurisdictionColorVar,
  getJurisdictionLabel,
  getJurisdictionOrder,
  getJurisdictionShortLabel,
  getLegalForceLabel,
  getLegalForceOrder,
} from '@/lib/taxonomy';

export const dynamic = 'force-dynamic';

interface FeaturedInstrument {
  id: string;
  title: string;
  jurisdiction: string;
  legalForce: string;
  obligationCount: number;
}

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Scope & pin',
    detail: 'Select Commonwealth, state, or court instruments pinned to live SHA-256 hashes.',
  },
  {
    step: '02',
    title: 'Record evidence & attest',
    detail: 'Assign internal control owners, due dates, and auditor-gated readiness states.',
  },
  {
    step: '03',
    title: 'Monitor SHA-256 drift',
    detail: 'Surface daily source-text changes and re-attest affected obligations.',
  },
] as const;

function buildCoverageStats(catalog: AuditCatalog | null): {
  stats: Record<string, JurisdictionMapStat>;
  instrumentCount: number;
  obligationCount: number;
  courtCount: number;
  catalogHash: string | null;
  featuredInstruments: FeaturedInstrument[];
} {
  const stats: Record<string, JurisdictionMapStat> = {};
  for (const jur of AUSTRALIA_JURISDICTION_ORDER) {
    stats[jur] = {
      jurisdiction: jur,
      label: getJurisdictionLabel(jur),
      policyCount: 0,
      obligationCount: 0,
      total: 0,
      evidenceRecorded: 0,
      gapIdentified: 0,
      driftReviewRequired: 0,
      notApplicable: 0,
      notAssessed: 0,
      assessedCount: 0,
      unacknowledgedDrifts: 0,
    };
  }

  if (!catalog) {
    return {
      stats,
      instrumentCount: 0,
      obligationCount: 0,
      courtCount: 31,
      catalogHash: null,
      featuredInstruments: [],
    };
  }

  const policyJurisdiction = new Map<string, string>();
  const obligationsByPolicy = new Map<string, number>();
  const scopeByPolicy = new Map(catalog.ruleScopes.map((scope) => [scope.policyId, scope]));
  let courtCount = 0;

  for (const policy of catalog.policies) {
    const jur = policy.jurisdiction.toLowerCase();
    policyJurisdiction.set(policy.id, jur);
    if (policy.type === 'practice_note') {
      courtCount += 1;
    }
    const target = stats[jur];
    if (target) {
      target.policyCount += 1;
    }
  }

  for (const obligation of catalog.obligations) {
    obligationsByPolicy.set(
      obligation.policyId,
      (obligationsByPolicy.get(obligation.policyId) ?? 0) + 1,
    );
    const jur = policyJurisdiction.get(obligation.policyId);
    if (!jur) continue;
    const target = stats[jur];
    if (target) {
      target.obligationCount += 1;
      target.total += 1;
      target.notAssessed += 1;
    }
  }

  const rankedCandidates: FeaturedInstrument[] = catalog.policies
    .map((policy) => {
      const scope = scopeByPolicy.get(policy.id);
      const legalForce =
        scope && scope.kind === 'rule' && scope.legalForce ? scope.legalForce : 'unscoped';
      return {
        id: policy.id,
        title: policy.title,
        jurisdiction: policy.jurisdiction.toLowerCase(),
        legalForce,
        obligationCount: obligationsByPolicy.get(policy.id) ?? 0,
      };
    })
    .sort((a, b) => {
      if ((b.obligationCount > 0 ? 1 : 0) !== (a.obligationCount > 0 ? 1 : 0)) {
        return (b.obligationCount > 0 ? 1 : 0) - (a.obligationCount > 0 ? 1 : 0);
      }
      const forceDiff = getLegalForceOrder(a.legalForce) - getLegalForceOrder(b.legalForce);
      if (forceDiff !== 0) return forceDiff;
      if (b.obligationCount !== a.obligationCount) return b.obligationCount - a.obligationCount;
      const jurDiff = getJurisdictionOrder(a.jurisdiction) - getJurisdictionOrder(b.jurisdiction);
      if (jurDiff !== 0) return jurDiff;
      return a.title.localeCompare(b.title);
    });

  const featuredInstruments: FeaturedInstrument[] = [];
  const seenJurisdictions = new Set<string>();
  for (const item of rankedCandidates) {
    if (featuredInstruments.length >= 3) break;
    if (seenJurisdictions.has(item.jurisdiction)) continue;
    seenJurisdictions.add(item.jurisdiction);
    featuredInstruments.push(item);
  }
  for (const item of rankedCandidates) {
    if (featuredInstruments.length >= 3) break;
    if (featuredInstruments.some((picked) => picked.id === item.id)) continue;
    featuredInstruments.push(item);
  }

  return {
    stats,
    instrumentCount: catalog.policies.length,
    obligationCount: catalog.obligations.length,
    courtCount: courtCount > 0 ? courtCount : 31,
    catalogHash: catalog.catalogVersion,
    featuredInstruments,
  };
}

export default async function AuditHomePage() {
  let catalog: AuditCatalog | null = null;
  try {
    catalog = await fetchAuditCatalog();
  } catch {
    catalog = null;
  }

  const coverage = buildCoverageStats(catalog);

  return (
    <div>
      <section className="landing-hero">
        <div className="landing-hero-copy">
          <p className="page-eyebrow">
            Australian AI audit readiness · Primary-sourced on policai.org
          </p>
          <h1 className="hero-title">
            Turn verified Australian AI rules into audit-ready evidence.
          </h1>
          <p className="landing-hero-lead">
            Built directly on Policai&apos;s SHA-256-fingerprinted register of Commonwealth, state,
            territory, and court AI instruments. Produce timestamped readiness packs in minutes,
            maintain human-attested evidence registers, and surface regulatory drift the day an
            official source hash changes.
          </p>
          <div className="landing-hero-actions">
            <Link href="/demo" className="btn">
              <span>Explore Live Demo</span>
              <IconArrowRight size={16} />
            </Link>
            <Link href="/pack" className="btn btn-secondary">
              Build Audit Pack
            </Link>
            <Link href="/workspaces" className="btn btn-secondary">
              Open Workspace
            </Link>
          </div>

          <dl className="landing-stats-strip">
            <div className="landing-stat-cell">
              <dt className="landing-stat-label">Verified instruments</dt>
              <dd className="landing-stat-value">
                {coverage.instrumentCount > 0 ? coverage.instrumentCount : 'Live'}
              </dd>
            </div>
            <div className="landing-stat-cell">
              <dt className="landing-stat-label">Pinned obligations</dt>
              <dd className="landing-stat-value">
                {coverage.obligationCount > 0 ? coverage.obligationCount : 'Pinned'}
              </dd>
            </div>
            <div className="landing-stat-cell">
              <dt className="landing-stat-label">Courts &amp; tribunals</dt>
              <dd className="landing-stat-value">{coverage.courtCount}</dd>
            </div>
            <div className="landing-stat-cell">
              <dt className="landing-stat-label">AU jurisdictions</dt>
              <dd className="landing-stat-value">9</dd>
            </div>
          </dl>

          {coverage.catalogHash ? (
            <p className="footer-provenance">
              LATEST SNAPSHOT SHA-256 · <code>{coverage.catalogHash.slice(0, 16)}…</code>
            </p>
          ) : null}

          <div className="landing-hero-ledger" aria-label="Primary-sourced instruments and audit workflow">
            {coverage.featuredInstruments.length > 0 ? (
              <>
                <div className="landing-ledger-head">
                  <span className="page-eyebrow">Live register highlights</span>
                  <Link href="/pack" className="landing-ledger-more underline-grow">
                    Explore full scope →
                  </Link>
                </div>
                <ul className="landing-ledger-list">
                  {coverage.featuredInstruments.map((item) => (
                    <li key={item.id} className="landing-ledger-item">
                      <Link
                        href={`/pack?policies=${encodeURIComponent(item.id)}`}
                        className="landing-ledger-link"
                      >
                        <div className="landing-ledger-main">
                          <span className="landing-ledger-meta">
                            <span
                              className="landing-ledger-dot"
                              style={{ background: getJurisdictionColorVar(item.jurisdiction) }}
                              aria-hidden="true"
                            />
                            <span>{getJurisdictionShortLabel(item.jurisdiction)}</span>
                            <span>·</span>
                            <span>{getLegalForceLabel(item.legalForce)}</span>
                          </span>
                          <span className="landing-ledger-title">{item.title}</span>
                        </div>
                        <span className="landing-ledger-count tabular">
                          {item.obligationCount > 0
                            ? `${item.obligationCount} ${item.obligationCount === 1 ? 'obligation' : 'obligations'}`
                            : 'Instrument scope'}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <div className="landing-ledger-head">
                  <span className="page-eyebrow">How Policai Audit works</span>
                  <Link href="/demo" className="landing-ledger-more underline-grow">
                    Inspect sample →
                  </Link>
                </div>
                <ol className="landing-ledger-list">
                  {WORKFLOW_STEPS.map((item) => (
                    <li key={item.step} className="landing-ledger-item landing-ledger-step-row">
                      <span className="landing-ledger-step tabular">{item.step}</span>
                      <div className="landing-ledger-main">
                        <span className="landing-ledger-title">{item.title}</span>
                        <span className="landing-ledger-desc">{item.detail}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        </div>

        <AustraliaReadinessMap
          mode="coverage"
          stats={coverage.stats}
          title="Live Australian catalog footprint"
          className="landing-hero-map"
        />
      </section>

      <section className="landing-section" aria-labelledby="offerings-heading">
        <div className="landing-section-head">
          <div>
            <p className="page-eyebrow">Three ways to use Policai Audit</p>
            <h2 id="offerings-heading" className="page-title">
              From one-off board packs to continuous drift-monitored workspaces
            </h2>
          </div>
          <p className="label">All prices in AUD incl. GST</p>
        </div>

        <div className="offering-grid">
          <article className="offering-card">
            <div>
              <p className="page-eyebrow">One-off deliverables</p>
              <h3 className="record-title" style={{ marginTop: '0.4rem' }}>
                One-Off Audit Packs
              </h3>
              <p className="audit-price">$249 – $495</p>
              <p className="field-hint">
                Generate a pinned, timestamped snapshot without a subscription. 100% creditable
                toward a workspace plan within 30 days.
              </p>
              <ul className="offering-features">
                <li>
                  <IconCheck size={15} />
                  <span>Court AI Pack ($249): all {coverage.courtCount} courts and tribunals</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Organisation Pack ($495): tailored Federal + state obligation scope</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Print-ready HTML/PDF board brief, CSV, JSON, Markdown, and web explorer</span>
                </li>
              </ul>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <Link href="/pack" className="btn btn-secondary">
                Preview Organisation Pack
              </Link>
              <Link href="/pack?pack=court" className="btn btn-ghost">
                Court Pack
              </Link>
            </div>
          </article>

          <article className="offering-card offering-card--featured">
            <div>
              <p className="page-eyebrow">Interactive preview · No account needed</p>
              <h3 className="record-title" style={{ marginTop: '0.4rem' }}>
                Live Interactive Demo
              </h3>
              <p className="audit-price">Free to inspect</p>
              <p className="field-hint">
                Test the full obligation workbench on a realistic multi-jurisdiction Australian
                assessment before purchasing or signing in.
              </p>
              <ul className="offering-features">
                <li>
                  <IconCheck size={15} />
                  <span>Interactive Australia readiness &amp; drift choropleth cross-filtering</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Slide-over source-quote drawer with verbatim pinpoints and SHA-256 hashes</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Gap triage queue, drift diff review, and print-ready brief preview</span>
                </li>
              </ul>
            </div>
            <Link href="/demo" className="btn">
              <span>Launch Live Demo</span>
              <IconArrowRight size={16} />
            </Link>
          </article>

          <article className="offering-card">
            <div>
              <p className="page-eyebrow">Recurring SaaS · Persistent registers</p>
              <h3 className="record-title" style={{ marginTop: '0.4rem' }}>
                Enterprise Workspaces
              </h3>
              <p className="audit-price">From $149/mo</p>
              <p className="field-hint">
                Continuous audit readiness for legal, risk, and governance teams across multiple
                AI systems and matters.
              </p>
              <ul className="offering-features">
                <li>
                  <IconCheck size={15} />
                  <span>Role-based control ownership &amp; auditor-gated attestation trails</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Daily SHA-256 drift detection with email and Slack/Teams digests</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Practitioner ($149/mo), Team ($449/mo, 10 seats), and Enterprise tiers</span>
                </li>
              </ul>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <Link href="/workspaces" className="btn btn-secondary">
                Open Workspaces
              </Link>
              <Link href="/login" className="btn btn-ghost">
                Sign in
              </Link>
            </div>
          </article>
        </div>
      </section>

      <section aria-labelledby="provenance-heading" style={{ paddingTop: '2.5rem' }}>
        <p className="page-eyebrow">Editorial &amp; cryptographic provenance</p>
        <h2 id="provenance-heading" className="page-title" style={{ marginTop: '0.4rem' }}>
          Built for defensible internal evidence, never automated legal verdicts
        </h2>

        <div className="provenance-ledger">
          <article className="provenance-item">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <IconFileText size={18} />
              <h3 className="section-title">Verbatim pinpoints &amp; SHA-256</h3>
            </div>
            <p>
              Every obligation row links directly to the primary official government or court
              instrument, carrying its verbatim scope quote, pinpoint locator, and verified SHA-256
              content hash from policai.org.
            </p>
          </article>

          <article className="provenance-item">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <IconRefreshCw size={18} />
              <h3 className="section-title">Automated drift flagging</h3>
            </div>
            <p>
              Scheduled catalog sync compares your pinned obligation hashes against the latest
              verified snapshot each day. Changed instruments automatically transition affected rows
              to <code>drift_review_required</code> for human review.
            </p>
          </article>

          <article className="provenance-item">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <IconScale size={18} />
              <h3 className="section-title">Strict non-legal-advice boundary</h3>
            </div>
            <p>
              Policai Audit never computes automated legal compliance verdicts. Every row records
              one of five human-owned readiness states: <code>not_assessed</code>,{' '}
              <code>evidence_recorded</code>, <code>gap_identified</code>,{' '}
              <code>not_applicable_documented</code>, or <code>drift_review_required</code>.
            </p>
          </article>
        </div>

        <div className="audit-banner" style={{ marginTop: '2rem', display: 'flex', gap: '0.75rem' }}>
          <IconShield size={18} style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }} />
          <div>
            <strong>General information and record-keeping infrastructure.</strong> Policai Audit
            does not provide legal advice. Always review primary instruments and obtain qualified
            Australian legal counsel for binding compliance determinations.
          </div>
        </div>
      </section>
    </div>
  );
}
