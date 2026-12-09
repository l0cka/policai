'use client';

import Link from 'next/link';
import { useMemo, useState, type CSSProperties } from 'react';
import {
  IconArrowRight,
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconMapPin,
  IconShield,
  IconX,
} from '@/components/icons';
import { CollectionNotice, TermsConsentField } from '@/components/legal/LegalConsent';
import { AustraliaReadinessMap } from '@/components/viz/AustraliaReadinessMap';
import { FacetBreakdownChart } from '@/components/viz/BreakdownCharts';
import type { AuditCatalog, PackScopeParams } from '@/lib/catalog';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';
import { PACK_PRODUCTS, type PackKind } from '@/lib/pricing';
import {
  getAudienceLabel,
  getJurisdictionColorVar,
  getJurisdictionLabel,
  getJurisdictionShortLabel,
  getLegalForceLabel,
  getModalityLabel,
  getThemeLabel,
  JURISDICTIONS,
  NON_UNIVERSAL_AUDIENCES,
} from '@/lib/taxonomy';
import {
  computePackCoverage,
  evaluateScopePreview,
  formatAuditDateTime,
  getModalityTone,
  selectSampleObligations,
  toggleListValue,
} from './pack-explorer-helpers';
import './packs.css';

export interface PackScopeBuilderProps {
  catalog: AuditCatalog | null;
  catalogError?: string | null;
  initialScope: PackScopeParams;
}

export function PackScopeBuilder({
  catalog,
  catalogError = null,
  initialScope,
}: PackScopeBuilderProps) {
  const [packKind, setPackKind] = useState<PackKind>(initialScope.packKind);
  const [jurisdictions, setJurisdictions] = useState<string[]>(initialScope.jurisdictions);
  const [audiences, setAudiences] = useState<string[]>(initialScope.audiences);
  const [pinnedPolicyIds, setPinnedPolicyIds] = useState<string[]>(initialScope.policyIds);
  const [themes, setThemes] = useState<string[]>(initialScope.themes ?? []);
  const [focusedJurisdiction, setFocusedJurisdiction] = useState<string | null>(
    initialScope.jurisdictions.length === 1 ? initialScope.jurisdictions[0] : null,
  );
  const [copiedHash, setCopiedHash] = useState(false);

  const activeProduct = PACK_PRODUCTS[packKind];

  const effectiveScope: PackScopeParams = useMemo(
    () => ({
      packKind,
      jurisdictions: packKind === 'organisation_pack' ? jurisdictions : [],
      audiences: packKind === 'organisation_pack' ? audiences : [],
      policyIds: pinnedPolicyIds,
      ...(packKind === 'organisation_pack' && themes.length > 0 ? { themes } : {}),
    }),
    [packKind, jurisdictions, audiences, pinnedPolicyIds, themes],
  );

  const checkoutPreview = useMemo(() => {
    if (!catalog) return null;
    return evaluateScopePreview(catalog, effectiveScope);
  }, [catalog, effectiveScope]);

  const courtFilteredPreview = useMemo(() => {
    if (!checkoutPreview) return null;
    if (packKind !== 'court_pack' || jurisdictions.length === 0) {
      return checkoutPreview;
    }
    const jurSet = new Set(jurisdictions);
    const filteredPolicies = checkoutPreview.policies.filter((policy) =>
      jurSet.has(policy.jurisdiction),
    );
    const policyIdSet = new Set(filteredPolicies.map((policy) => policy.id));
    const filteredObligations = checkoutPreview.obligations.filter((ob) =>
      policyIdSet.has(ob.policyId),
    );
    const filteredScopes: typeof checkoutPreview.scopesByPolicyId = {};
    for (const policy of filteredPolicies) {
      const scope = checkoutPreview.scopesByPolicyId[policy.id];
      if (scope) filteredScopes[policy.id] = scope;
    }
    const filteredRows = checkoutPreview.rows.filter((row) => policyIdSet.has(row.policyId));
    return {
      policies: filteredPolicies,
      scopesByPolicyId: filteredScopes,
      obligations: filteredObligations,
      rows: filteredRows,
      coverage: computePackCoverage({
        policies: filteredPolicies,
        scopesByPolicyId: filteredScopes,
        obligations: filteredObligations,
      }),
    };
  }, [checkoutPreview, packKind, jurisdictions]);

  const displayedPreview = courtFilteredPreview;

  const baseJurisdictionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!catalog) return counts;
    const baseScope = evaluateScopePreview(catalog, {
      packKind,
      audiences: packKind === 'organisation_pack' ? audiences : [],
      jurisdictions: [],
      policyIds: [],
      ...(packKind === 'organisation_pack' && themes.length > 0 ? { themes } : {}),
    });
    for (const jur of JURISDICTIONS) {
      counts[jur.key] = baseScope.coverage.byJurisdiction[jur.key]?.policyCount ?? 0;
    }
    return counts;
  }, [catalog, packKind, audiences, themes]);

  const sampleObligations = useMemo(() => {
    if (!displayedPreview) return [];
    return selectSampleObligations(displayedPreview.rows, 6);
  }, [displayedPreview]);

  const handlePackKindChange = (nextKind: PackKind) => {
    setPackKind(nextKind);
    setPinnedPolicyIds([]);
  };

  const handleToggleJurisdiction = (jurKey: string) => {
    setPinnedPolicyIds([]);
    setJurisdictions((prev) => {
      const next = toggleListValue(prev, jurKey);
      if (next.includes(jurKey)) {
        setFocusedJurisdiction(jurKey);
      } else {
        setFocusedJurisdiction(next.length > 0 ? next[next.length - 1] : null);
      }
      return next;
    });
  };

  const handleMapSelectJurisdiction = (jur: string | null) => {
    if (jur === null) {
      if (focusedJurisdiction && jurisdictions.includes(focusedJurisdiction)) {
        handleToggleJurisdiction(focusedJurisdiction);
      } else {
        setFocusedJurisdiction(null);
      }
      return;
    }
    handleToggleJurisdiction(jur);
  };

  const handleToggleAudience = (audienceKey: string) => {
    setPinnedPolicyIds([]);
    setAudiences((prev) => toggleListValue(prev, audienceKey));
  };

  const handleCopyCatalogHash = async () => {
    if (!catalog?.catalogVersion || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(catalog.catalogVersion);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 2000);
    } catch {
      setCopiedHash(false);
    }
  };

  const scopeJurisdictionSummary =
    packKind === 'court_pack'
      ? 'All Australian courts & tribunals'
      : jurisdictions.length === 0
        ? 'All 9 Australian jurisdictions'
        : jurisdictions.includes('federal')
          ? jurisdictions.map(getJurisdictionShortLabel).join(', ')
          : `FED (nationwide) + ${jurisdictions.map(getJurisdictionShortLabel).join(', ')}`;

  const scopeAudienceSummary =
    packKind === 'court_pack'
      ? 'Lawyers, parties & judicial officers'
      : audiences.length === 0
        ? 'All organisation types'
        : audiences.map(getAudienceLabel).join('; ');

  return (
    <div className="pack-builder">
      <section aria-labelledby="pack-kind-heading">
        <div className="pack-section-head" style={{ marginBottom: 'var(--space-3)' }}>
          <div>
            <p className="page-eyebrow">Step 1: select pack format</p>
            <h2 id="pack-kind-heading" className="section-title">
              Choose a court AI pack or a tailored organisation pack
            </h2>
          </div>
          <p className="label">One-off AUD payment, no GST charged, 90-day hosted explorer</p>
        </div>

        <div className="pack-kind-grid" role="group" aria-label="Audit pack type">
          <button
            type="button"
            className="pack-kind-card"
            aria-pressed={packKind === 'organisation_pack'}
            onClick={() => handlePackKindChange('organisation_pack')}
          >
            <div>
              <div className="pack-kind-head">
                <p className="page-eyebrow">Enterprise and government</p>
                <span className="pack-kind-price">AUD $495</span>
              </div>
              <h3 className="record-title" style={{ marginTop: 'var(--space-1)' }}>
                {PACK_PRODUCTS.organisation_pack.name}
              </h3>
              <p className="pack-kind-desc" style={{ marginTop: 'var(--space-2)' }}>
                {PACK_PRODUCTS.organisation_pack.description}
              </p>
            </div>
            <div className="pack-kind-meta">
              <span>Tailored jurisdiction &amp; audience scope</span>
              <span>·</span>
              <span>Web explorer and 4 export formats</span>
            </div>
          </button>

          <button
            type="button"
            className="pack-kind-card"
            aria-pressed={packKind === 'court_pack'}
            onClick={() => handlePackKindChange('court_pack')}
          >
            <div>
              <div className="pack-kind-head">
                <p className="page-eyebrow">Litigation and chambers</p>
                <span className="pack-kind-price">AUD $249</span>
              </div>
              <h3 className="record-title" style={{ marginTop: 'var(--space-1)' }}>
                {PACK_PRODUCTS.court_pack.name}
              </h3>
              <p className="pack-kind-desc" style={{ marginTop: 'var(--space-2)' }}>
                {PACK_PRODUCTS.court_pack.description}
              </p>
            </div>
            <div className="pack-kind-meta">
              <span>All Australian court &amp; tribunal practice notes</span>
              <span>·</span>
              <span>Web explorer and 4 export formats</span>
            </div>
          </button>
        </div>
      </section>

      <div className="pack-builder-layout">
        <div className="pack-builder-main">
          {pinnedPolicyIds.length > 0 ? (
            <div className="audit-banner" style={{ marginBlock: 0 }}>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 'var(--space-3)',
                }}
              >
                <span>
                  Custom instrument selection active ({pinnedPolicyIds.length} pinned instrument
                  {pinnedPolicyIds.length === 1 ? '' : 's'}).
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPinnedPolicyIds([])}
                >
                  <IconX size={14} />
                  <span>Clear pinned selection</span>
                </button>
              </div>
            </div>
          ) : null}

          {packKind === 'organisation_pack' && themes.length > 0 ? (
            <div className="audit-banner" style={{ marginBlock: 0 }}>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 'var(--space-3)',
                }}
              >
                <span>
                  Sector / theme filter active:{' '}
                  <strong>{themes.map(getThemeLabel).join(', ')}</strong>.
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setThemes([])}
                >
                  <IconX size={14} />
                  <span>Clear theme filter</span>
                </button>
              </div>
            </div>
          ) : null}

          <section className="pack-section" aria-labelledby="scope-jurisdictions-heading">
            <div className="pack-section-head">
              <div>
                <p className="page-eyebrow">
                  {packKind === 'court_pack'
                    ? 'Step 2: preview filter — Court Pack includes all 9 Australian jurisdictions'
                    : 'Step 2: jurisdiction footprint'}
                </p>
                <h2 id="scope-jurisdictions-heading" className="section-title">
                  {packKind === 'court_pack'
                    ? 'Preview filter — Court Pack includes all 9 Australian jurisdictions'
                    : 'Australian jurisdictions'}
                </h2>
              </div>
              {jurisdictions.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setJurisdictions([]);
                    setFocusedJurisdiction(null);
                    setPinnedPolicyIds([]);
                  }}
                >
                  {packKind === 'court_pack' ? 'Show all 9 in preview' : 'All Australia'}
                </button>
              ) : (
                <span className="label">All 9 jurisdictions active</span>
              )}
            </div>

            <p className="field-hint">
              {packKind === 'organisation_pack'
                ? 'Toggle jurisdictions below or click directly on the Australia map. Commonwealth (Federal) laws apply nationwide and are automatically included alongside selected states or territories; select Federal alone for a Commonwealth-only pack.'
                : 'The Court AI Readiness Pack delivers all verified Australian court and tribunal practice notes nationwide. Toggle jurisdictions below or click the map to inspect regional court obligations in the preview.'}
            </p>

            <div className="pack-pill-group" role="group" aria-label="Toggle Australian jurisdictions">
              {JURISDICTIONS.map((jur) => {
                const selected = jurisdictions.includes(jur.key);
                const count = baseJurisdictionCounts[jur.key];
                return (
                  <button
                    key={jur.key}
                    type="button"
                    className="pack-toggle-pill"
                    aria-pressed={selected}
                    onClick={() => handleToggleJurisdiction(jur.key)}
                  >
                    <span
                      className="pack-jd-dot"
                      style={{ background: getJurisdictionColorVar(jur.key) }}
                      aria-hidden="true"
                    />
                    <span className="pack-pill-code">{jur.shortLabel}</span>
                    <span>{jur.label}</span>
                    {catalog ? <span className="pack-pill-count">{count ?? 0}</span> : null}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="pack-section pack-section--hair" aria-labelledby="scope-audiences-heading">
            <div className="pack-section-head">
              <div>
                <p className="page-eyebrow">Step 3: regulated entity profile</p>
                <h2 id="scope-audiences-heading" className="section-title">
                  Target audiences
                </h2>
              </div>
              {packKind === 'organisation_pack' && audiences.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setAudiences([]);
                    setPinnedPolicyIds([]);
                  }}
                >
                  Clear audiences ({audiences.length})
                </button>
              ) : null}
            </div>

            {packKind === 'court_pack' ? (
              <div className="audit-banner" style={{ marginBlock: 0 }}>
                <p style={{ margin: 0 }}>
                  Court AI Pack automatically scopes to <strong>court and tribunal practice notes</strong>{' '}
                  affecting lawyers, parties, and judicial officers.{' '}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ paddingInline: '0.4rem', minHeight: 'auto', verticalAlign: 'baseline' }}
                    onClick={() => handlePackKindChange('organisation_pack')}
                  >
                    Switch to Organisation Pack
                  </button>{' '}
                  to tailor across privacy, financial services, Commonwealth, and state government duties.
                </p>
              </div>
            ) : (
              <>
                <p className="field-hint">
                  Leave unselected to include all entity types, or pick one or more profiles.
                  Universal rules applying to any organisation using AI remain included automatically.
                </p>
                <div className="pack-pill-group" role="group" aria-label="Toggle target audiences">
                  {NON_UNIVERSAL_AUDIENCES.map((audience) => {
                    const selected = audiences.includes(audience.key);
                    return (
                      <button
                        key={audience.key}
                        type="button"
                        className="pack-toggle-pill"
                        aria-pressed={selected}
                        onClick={() => handleToggleAudience(audience.key)}
                      >
                        {selected ? <IconCheck size={14} /> : null}
                        <span>{audience.label}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {catalog && displayedPreview && checkoutPreview ? (
            <>
              <section aria-label="Matched scope summary">
                <dl className="pack-kpi-strip">
                  <div className="pack-kpi-cell">
                    <dt className="pack-kpi-label">Matched instruments</dt>
                    <dd className="pack-kpi-value">{displayedPreview.coverage.policyCount}</dd>
                    {packKind === 'court_pack' && jurisdictions.length > 0 ? (
                      <dd className="pack-kpi-sub">
                        {checkoutPreview.coverage.policyCount} total in Court Pack
                      </dd>
                    ) : null}
                  </div>
                  <div className="pack-kpi-cell">
                    <dt className="pack-kpi-label">Structured obligations</dt>
                    <dd className="pack-kpi-value">{displayedPreview.coverage.obligationCount}</dd>
                    {displayedPreview.coverage.instrumentFallbackCount > 0 ? (
                      <dd className="pack-kpi-sub">
                        +{displayedPreview.coverage.instrumentFallbackCount} instrument-level scopes
                      </dd>
                    ) : null}
                  </div>
                  <div className="pack-kpi-cell">
                    <dt className="pack-kpi-label">Jurisdictions covered</dt>
                    <dd className="pack-kpi-value">
                      {displayedPreview.coverage.jurisdictionCount} / 9
                    </dd>
                    <dd className="pack-kpi-sub">
                      {displayedPreview.coverage.courtCount} court practice note
                      {displayedPreview.coverage.courtCount === 1 ? '' : 's'}
                    </dd>
                  </div>
                  <div className="pack-kpi-cell">
                    <dt className="pack-kpi-label">Catalog SHA-256</dt>
                    <dd className="pack-kpi-value" style={{ fontSize: '1.1rem', paddingTop: '0.2rem' }}>
                      <code>{catalog.catalogVersion.slice(0, 12)}…</code>
                    </dd>
                    <dd className="pack-kpi-sub">
                      {formatAuditDateTime(catalog.generatedAt)}
                    </dd>
                  </div>
                </dl>
              </section>

              <AustraliaReadinessMap
                mode="coverage"
                stats={displayedPreview.coverage.byJurisdiction}
                selectedJurisdiction={focusedJurisdiction}
                onSelectJurisdiction={handleMapSelectJurisdiction}
                title="Live matched Australian coverage"
              />

              <div className="breakdown-grid">
                <FacetBreakdownChart
                  mode="coverage"
                  eyebrow="Legal standing"
                  title="By legal force"
                  items={displayedPreview.coverage.byLegalForce}
                  emptyMessage="No instruments match the current scope."
                />
                <FacetBreakdownChart
                  mode="coverage"
                  eyebrow="Regulatory domains"
                  title="By theme"
                  items={displayedPreview.coverage.byTheme}
                  initialLimit={8}
                  emptyMessage="No themes match the current scope."
                />
              </div>

              <section className="pack-section" aria-labelledby="sample-obligations-heading">
                <div className="pack-section-head">
                  <div>
                    <p className="page-eyebrow">Primary-source preview</p>
                    <h2 id="sample-obligations-heading" className="section-title">
                      Sample verbatim obligations &amp; SHA-256 pinpoints
                    </h2>
                  </div>
                  <p className="label">
                    Showing {sampleObligations.length} of{' '}
                    {displayedPreview.coverage.obligationCount > 0
                      ? `${displayedPreview.coverage.obligationCount} obligations`
                      : `${displayedPreview.coverage.policyCount} instruments`}
                  </p>
                </div>

                {sampleObligations.length === 0 ? (
                  <p className="field-hint">
                    No instruments match the selected filters. Clear one or more filters to inspect
                    matched obligations.
                  </p>
                ) : (
                  <div className="pack-sample-list">
                    {sampleObligations.map((row) => {
                      const railStyle = {
                        '--rail-color': getJurisdictionColorVar(row.jurisdiction),
                      } as CSSProperties;
                      const modalityTone = getModalityTone(row.modality);

                      return (
                        <article
                          key={row.key}
                          className="pack-sample-item"
                          style={railStyle}
                        >
                          <div className="pack-sample-meta">
                            <span
                              className="pack-jd-dot"
                              style={{ background: getJurisdictionColorVar(row.jurisdiction) }}
                              aria-hidden="true"
                            />
                            <span>{getJurisdictionLabel(row.jurisdiction)}</span>
                            <span>·</span>
                            <span className="pack-force-tag">
                              {getLegalForceLabel(row.legalForce)}
                            </span>
                            {row.modality ? (
                              <span className={`pack-modality-tag pack-modality-tag--${modalityTone}`}>
                                {getModalityLabel(row.modality)}
                              </span>
                            ) : (
                              <span className="pack-modality-tag pack-modality-tag--neutral">
                                Instrument scope
                              </span>
                            )}
                          </div>

                          <h3 className="pack-accordion-title">{row.policy.title}</h3>
                          <p className="pack-sample-action">
                            <strong>{row.actor}:</strong> {row.action}
                          </p>

                          {row.quote ? (
                            <blockquote className="source-quote">&ldquo;{row.quote}&rdquo;</blockquote>
                          ) : null}

                          <div className="pack-sample-foot">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                              <IconMapPin size={13} />
                              <span>Pinpoint: {row.locator}</span>
                            </span>
                            <span>
                              SHA-256 <code>{row.sourceContentHash.slice(0, 16)}…</code>
                            </span>
                            <a
                              href={row.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              referrerPolicy="no-referrer"
                              className="pack-external-link"
                            >
                              <span>Primary source</span>
                              <IconExternalLink size={13} />
                            </a>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          ) : (
            <section className="pack-section">
              <div className="audit-banner" style={{ marginBlock: 0 }}>
                <strong>Live catalog preview temporarily unavailable.</strong>{' '}
                {catalogError ? `(${catalogError}) ` : ''}
                Your Audit Pack will still be generated against the latest SHA-256-verified
                snapshot on policai.org at checkout.
              </div>
            </section>
          )}
        </div>

        <aside className="pack-builder-sidebar" aria-label="Pack checkout and upgrade details">
          <div className="pack-checkout-card">
            <div>
              <p className="page-eyebrow">Purchase via Stripe checkout</p>
              <h2 className="record-title" style={{ marginTop: 'var(--space-1)' }}>
                {activeProduct.name}
              </h2>
              <p className="audit-price">{activeProduct.displayPrice}</p>
            </div>

            <dl className="pack-checkout-summary">
              <div className="pack-checkout-summary-row">
                <dt>Instruments in pack</dt>
                <dd>{checkoutPreview ? checkoutPreview.coverage.policyCount : 'Latest snapshot'}</dd>
              </div>
              <div className="pack-checkout-summary-row">
                <dt>Structured obligations</dt>
                <dd>
                  {checkoutPreview ? checkoutPreview.coverage.obligationCount : 'All verified'}
                </dd>
              </div>
              <div className="pack-checkout-summary-row">
                <dt>Jurisdictions</dt>
                <dd>
                  {scopeJurisdictionSummary}
                  {packKind === 'court_pack' && jurisdictions.length > 0
                    ? ` (previewing ${jurisdictions.map(getJurisdictionShortLabel).join(', ')})`
                    : ''}
                </dd>
              </div>
              <div className="pack-checkout-summary-row">
                <dt>Audiences</dt>
                <dd>{scopeAudienceSummary}</dd>
              </div>
              {packKind === 'organisation_pack' && themes.length > 0 ? (
                <div className="pack-checkout-summary-row">
                  <dt>Sector / themes</dt>
                  <dd>{themes.map(getThemeLabel).join(', ')}</dd>
                </div>
              ) : null}
              <div className="pack-checkout-summary-row">
                <dt>Deliverables</dt>
                <dd>Web Explorer + HTML/PDF, CSV, MD, JSON</dd>
              </div>
            </dl>

            <form action="/api/checkout/pack" method="POST" className="pack-checkout-form">
              <input type="hidden" name="packKind" value={packKind} />
              <input
                type="hidden"
                name="who"
                value={packKind === 'organisation_pack' ? audiences.join(',') : ''}
              />
              <input
                type="hidden"
                name="j"
                value={packKind === 'organisation_pack' ? jurisdictions.join(',') : ''}
              />
              <input
                type="hidden"
                name="themes"
                value={packKind === 'organisation_pack' ? themes.join(',') : ''}
              />
              <input type="hidden" name="policies" value={pinnedPolicyIds.join(',')} />

              <label className="field">
                <span>Work email (for receipt &amp; pack link)</span>
                <input
                  type="email"
                  name="email"
                  required
                  autoComplete="email"
                  placeholder="name@organisation.com.au"
                  className="input"
                />
                <span className="field-hint">
                  Stripe Checkout issues a PDF invoice and receipt. No GST is charged: Tideflow Pty Ltd is not registered for GST.
                </span>
              </label>
              <CollectionNotice purpose="deliver your Audit Pack and receipt" />
              <TermsConsentField />

              <button type="submit" className="btn">
                <span>Continue to Stripe checkout</span>
                <IconArrowRight size={16} />
              </button>
            </form>

            {catalog ? (
              <div className="pack-hash-row">
                <span className="label">Catalog SHA-256:</span>
                <code className="pack-hash-code">{catalog.catalogVersion.slice(0, 16)}…</code>
                <button
                  type="button"
                  className="pack-copy-btn"
                  onClick={handleCopyCatalogHash}
                >
                  {copiedHash ? <IconCheck size={12} /> : <IconCopy size={12} />}
                  <span>{copiedHash ? 'Copied' : 'Copy full'}</span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="pack-credit-card">
            <p className="page-eyebrow">30-day 100% upgrade credit</p>
            <h3 className="section-title">Credit your full pack fee toward a live workspace</h3>
            <p className="pack-kind-desc">
              100% of your {packKind === 'court_pack' ? 'AUD $249' : 'AUD $495'} pack fee can be
              credited toward a <strong>Practitioner ($149/mo)</strong> or{' '}
              <strong>Team ($449/mo, 10 seats)</strong> workspace subscription within 30 days of
              purchase, unlocking persistent control tracking, auditor-gated attestation trails,
              and automated nightly SHA-256 source drift alerts.
            </p>
            <div className="pack-demo-callout">
              <p className="label">Want to inspect the deliverable before buying?</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                <Link href="/pack/sample" className="btn btn-secondary">
                  <span>Sample board brief</span>
                  <IconArrowRight size={15} />
                </Link>
                <Link href="/demo" className="btn btn-ghost">
                  <span>Open the sample workspace</span>
                </Link>
              </div>
            </div>
          </div>

          <div className="audit-banner" style={{ marginBlock: 0, display: 'flex', gap: '0.65rem' }}>
            <IconShield
              size={18}
              style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }}
            />
            <p style={{ margin: 0, fontSize: 'var(--type-small)' }}>{NON_LEGAL_ADVICE_NOTICE}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
