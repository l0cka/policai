'use client';

import Link from 'next/link';
import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import {
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconCopy,
  IconDownload,
  IconExternalLink,
  IconFileText,
  IconMapPin,
  IconPrinter,
  IconSearch,
  IconShield,
  IconX,
} from '@/components/icons';
import { PageIntro } from '@/components/layout/PageIntro';
import { AustraliaReadinessMap } from '@/components/viz/AustraliaReadinessMap';
import { FacetBreakdownChart } from '@/components/viz/BreakdownCharts';
import type { PackScopeParams } from '@/lib/catalog';
import { copyTextToClipboard } from '@/lib/clipboard';
import type { AuditPackDocument } from '@/lib/export-pack';
import { PACK_PRODUCTS } from '@/lib/pricing';
import {
  getJurisdictionColorVar,
  getJurisdictionLabel,
  getJurisdictionShortLabel,
  getLegalForceLabel,
  getModalityLabel,
  getThemeLabel,
} from '@/lib/taxonomy';
import {
  buildPackInstrumentRows,
  buildPackTrackerRows,
  collectAvailableFacets,
  computeDaysRemaining,
  computePackCoverage,
  DEFAULT_PACK_FILTERS,
  filterPackInstrumentRows,
  filterPackObligationRows,
  formatAuditDate,
  formatAuditDateTime,
  getModalityTone,
  type PackExplorerFilters,
  type PackViewMode,
} from './pack-explorer-helpers';
import './packs.css';

export interface PackExplorerProps {
  token: string;
  document: AuditPackDocument;
  packKind: PackScopeParams['packKind'];
  purchaserEmail: string;
  createdAt: string;
  expiresAt: string;
  creditPromoCode: string | null;
  creditExpiresAt: string;
  serverNowMs?: number;
}

const PACK_VIEW_MODES: readonly PackViewMode[] = ['obligations', 'instruments'];

export function PackExplorer({
  token,
  document,
  packKind,
  purchaserEmail,
  createdAt,
  expiresAt,
  creditPromoCode,
  creditExpiresAt,
  serverNowMs,
}: PackExplorerProps) {
  const initialViewMode: PackViewMode =
    document.obligations.length > 0 ? 'obligations' : 'instruments';

  const [filters, setFilters] = useState<PackExplorerFilters>({
    ...DEFAULT_PACK_FILTERS,
    viewMode: initialViewMode,
  });
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [copyFeedback, setCopyFeedback] = useState<{ id: string; ok: boolean } | null>(null);
  const viewTabRefs = useRef(new Map<PackViewMode, HTMLButtonElement>());
  const searchInputRef = useRef<HTMLInputElement>(null);

  const encodedToken = encodeURIComponent(token);
  const product = PACK_PRODUCTS[packKind];

  const allTrackerRows = useMemo(
    () =>
      buildPackTrackerRows({
        policies: document.policies,
        scopesByPolicyId: document.scopesByPolicyId,
        obligations: document.obligations,
      }),
    [document.policies, document.scopesByPolicyId, document.obligations],
  );

  const structuredRows = useMemo(
    () => allTrackerRows.filter((row) => !row.isInstrumentLevel),
    [allTrackerRows],
  );

  const instrumentRows = useMemo(
    () =>
      buildPackInstrumentRows({
        policies: document.policies,
        scopesByPolicyId: document.scopesByPolicyId,
        obligations: document.obligations,
      }),
    [document.policies, document.scopesByPolicyId, document.obligations],
  );

  const coverage = useMemo(
    () =>
      computePackCoverage({
        policies: document.policies,
        scopesByPolicyId: document.scopesByPolicyId,
        obligations: document.obligations,
      }),
    [document.policies, document.scopesByPolicyId, document.obligations],
  );

  const facets = useMemo(
    () => collectAvailableFacets(structuredRows, instrumentRows),
    [structuredRows, instrumentRows],
  );

  const filteredObligations = useMemo(
    () => filterPackObligationRows(structuredRows, filters),
    [structuredRows, filters],
  );

  const filteredInstruments = useMemo(
    () => filterPackInstrumentRows(instrumentRows, filters),
    [instrumentRows, filters],
  );

  const activeItemKeys = useMemo(
    () =>
      filters.viewMode === 'obligations'
        ? filteredObligations.map((row) => row.key)
        : filteredInstruments.map((row) => row.policy.id),
    [filters.viewMode, filteredObligations, filteredInstruments],
  );

  const allVisibleExpanded =
    activeItemKeys.length > 0 && activeItemKeys.every((key) => Boolean(expandedKeys[key]));

  const hasActiveFilters = Boolean(
    filters.query.trim() ||
      filters.jurisdiction ||
      filters.legalForce ||
      filters.modality ||
      filters.theme,
  );

  const referenceNowMs = serverNowMs ?? Date.parse(createdAt);
  const daysRemaining = computeDaysRemaining(expiresAt, referenceNowMs);
  const creditDaysRemaining = computeDaysRemaining(creditExpiresAt, referenceNowMs);

  const isCopied = (id: string) => copyFeedback?.id === id && copyFeedback.ok;

  const switchViewMode = (mode: PackViewMode) => {
    setFilters((prev) => ({ ...prev, viewMode: mode }));
    viewTabRefs.current.get(mode)?.focus();
  };

  const handleViewTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentMode: PackViewMode,
  ) => {
    const index = PACK_VIEW_MODES.indexOf(currentMode);
    if (index < 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      switchViewMode(PACK_VIEW_MODES[(index + 1) % PACK_VIEW_MODES.length]);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      switchViewMode(PACK_VIEW_MODES[(index - 1 + PACK_VIEW_MODES.length) % PACK_VIEW_MODES.length]);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      switchViewMode(PACK_VIEW_MODES[0]);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      switchViewMode(PACK_VIEW_MODES[PACK_VIEW_MODES.length - 1]);
    }
  };

  const clearSearchAndRefocus = () => {
    setFilters((prev) => ({ ...prev, query: '' }));
    searchInputRef.current?.focus();
  };

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    setCopyFeedback({ id, ok });
    window.setTimeout(() => {
      setCopyFeedback((current) => (current?.id === id ? null : current));
    }, 2000);
  };

  const toggleRow = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleExpandAll = () => {
    if (allVisibleExpanded) {
      setExpandedKeys({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const key of activeItemKeys) {
      next[key] = true;
    }
    setExpandedKeys(next);
  };

  const resetFilters = () => {
    setFilters((prev) => ({
      ...DEFAULT_PACK_FILTERS,
      viewMode: prev.viewMode,
    }));
  };

  const handleInspectInstrumentObligations = (policyTitle: string, jurisdiction: string) => {
    setFilters({
      query: policyTitle,
      jurisdiction,
      legalForce: null,
      modality: null,
      theme: null,
      viewMode: 'obligations',
    });
  };

  const upgradeRedirectParams = new URLSearchParams();
  upgradeRedirectParams.set('upgrade', '1');
  upgradeRedirectParams.set('pack', packKind === 'court_pack' ? 'court' : 'organisation');
  if (document.scope.audiences.length > 0) {
    upgradeRedirectParams.set('who', document.scope.audiences.join(','));
  }
  if (document.scope.jurisdictions.length > 0) {
    upgradeRedirectParams.set('j', document.scope.jurisdictions.join(','));
  }
  if (document.scope.policyIds.length > 0) {
    upgradeRedirectParams.set('policies', document.scope.policyIds.join(','));
  }
  if (document.scope.themes && document.scope.themes.length > 0) {
    upgradeRedirectParams.set('theme', document.scope.themes.join(','));
  }
  if (document.packTitle) {
    upgradeRedirectParams.set('title', document.packTitle);
  }
  const upgradeLoginParams = new URLSearchParams();
  upgradeLoginParams.set('redirectTo', `/workspaces?${upgradeRedirectParams.toString()}`);
  if (purchaserEmail) {
    upgradeLoginParams.set('email', purchaserEmail);
  }
  const upgradeWorkspaceHref = `/login?${upgradeLoginParams.toString()}`;

  return (
    <div className="pack-explorer">
      <PageIntro
        eyebrow={packKind === 'court_pack' ? 'Court AI pack' : 'Organisation AI pack'}
        title={document.packTitle}
        lead="Frozen, primary-sourced Australian AI obligation snapshot with verbatim quotes, pinpoint locators, and SHA-256 verification hashes from policai.org."
        actions={
          <>
            <a
              href={`/api/packs/${encodedToken}?format=html&view=summary`}
              className="btn btn-secondary btn-sm"
            >
              <IconFileText size={15} />
              <span>Board summary print view</span>
            </a>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => window.print()}
            >
              <IconPrinter size={15} />
              <span>Print board summary</span>
            </button>
          </>
        }
      />

      <section aria-label="Pack provenance and expiry ledger">
        <dl className="pack-provenance-ledger">
          <div className="pack-provenance-cell">
            <dt className="pack-kpi-label">Prepared for</dt>
            <dd className="pack-provenance-value">{purchaserEmail}</dd>
            <dd className="pack-kpi-sub">{product.displayPrice}</dd>
          </div>

          <div className="pack-provenance-cell">
            <dt className="pack-kpi-label">Snapshot frozen</dt>
            <dd className="pack-provenance-value">
              <time dateTime={createdAt}>{formatAuditDateTime(createdAt)}</time>
            </dd>
            <dd className="pack-kpi-sub">
              Catalog generated {formatAuditDate(document.catalogGeneratedAt)}
            </dd>
          </div>

          <div className="pack-provenance-cell">
            <dt className="pack-kpi-label">90-day hosted expiry</dt>
            <dd className="pack-provenance-value">
              <time dateTime={expiresAt}>{formatAuditDate(expiresAt)}</time>
            </dd>
            <dd className="pack-kpi-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <IconClock size={12} />
              <span>{daysRemaining} days remaining</span>
            </dd>
          </div>

          <div className="pack-provenance-cell">
            <dt className="pack-kpi-label">Pinned catalog SHA-256</dt>
            <dd style={{ margin: 0 }}>
              <code className="pack-hash-code">{document.catalogVersion}</code>
            </dd>
            <dd className="pack-hash-row">
              <button
                type="button"
                className="pack-copy-btn"
                onClick={() => handleCopy('catalog-sha', document.catalogVersion)}
              >
                {isCopied('catalog-sha') ? <IconCheck size={12} /> : <IconCopy size={12} />}
                <span>{isCopied('catalog-sha') ? 'Copied SHA-256' : 'Copy SHA-256'}</span>
              </button>
            </dd>
          </div>
        </dl>
        <p
          role="status"
          aria-live="polite"
          style={{
            margin: 'var(--space-1) 0 0',
            minHeight: '1.25em',
            fontSize: 'var(--type-small)',
            color:
              copyFeedback && !copyFeedback.ok ? 'var(--alarm)' : 'var(--muted-foreground)',
          }}
        >
          {copyFeedback ? (copyFeedback.ok ? 'Copied to clipboard' : 'Copy failed') : ''}
        </p>
      </section>

      <div className="audit-banner" style={{ marginBlock: 0, display: 'flex', gap: '0.75rem' }}>
        <IconShield
          size={18}
          style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }}
        />
        <div>
          <strong>Provenance &amp; non-legal-advice notice.</strong> {document.notice}
        </div>
      </div>

      <section
        className="pack-downloads-bar"
        aria-label="Download pack formats and board summary"
        data-print-hidden
      >
        <div>
          <p className="page-eyebrow">Direct downloads &amp; board summary</p>
          <p className="field-hint">
            Save local copies of this frozen snapshot before {formatAuditDate(expiresAt)}.
          </p>
        </div>

        <div className="pack-downloads-group">
          <a href={`/api/packs/${encodedToken}?format=html`} className="btn btn-sm">
            <IconDownload size={14} />
            <span>Full HTML / PDF</span>
          </a>
          <a
            href={`/api/packs/${encodedToken}?format=html&view=summary`}
            className="btn btn-secondary btn-sm"
          >
            <IconFileText size={14} />
            <span>Board summary view</span>
          </a>
          <a href={`/api/packs/${encodedToken}?format=csv`} className="btn btn-secondary btn-sm">
            <IconDownload size={14} />
            <span>CSV</span>
          </a>
          <a href={`/api/packs/${encodedToken}?format=md`} className="btn btn-secondary btn-sm">
            <IconDownload size={14} />
            <span>Markdown</span>
          </a>
          <a href={`/api/packs/${encodedToken}?format=json`} className="btn btn-secondary btn-sm">
            <IconDownload size={14} />
            <span>JSON</span>
          </a>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => window.print()}
          >
            <IconPrinter size={14} />
            <span>Print</span>
          </button>
        </div>
      </section>

      <section aria-label="Frozen pack coverage summary">
        <dl className="pack-kpi-strip">
          <div className="pack-kpi-cell">
            <dt className="pack-kpi-label">Instruments in scope</dt>
            <dd className="pack-kpi-value">{coverage.policyCount}</dd>
          </div>
          <div className="pack-kpi-cell">
            <dt className="pack-kpi-label">Structured obligations</dt>
            <dd className="pack-kpi-value">{coverage.obligationCount}</dd>
          </div>
          <div className="pack-kpi-cell">
            <dt className="pack-kpi-label">Jurisdictions</dt>
            <dd className="pack-kpi-value">{coverage.jurisdictionCount} / 9</dd>
          </div>
          <div className="pack-kpi-cell">
            <dt className="pack-kpi-label">Court practice notes</dt>
            <dd className="pack-kpi-value">{coverage.courtCount}</dd>
          </div>
        </dl>
      </section>

      <AustraliaReadinessMap
        mode="coverage"
        stats={coverage.byJurisdiction}
        selectedJurisdiction={filters.jurisdiction}
        onSelectJurisdiction={(jur) => setFilters((prev) => ({ ...prev, jurisdiction: jur }))}
        title="Pack coverage by Australian jurisdiction"
      />

      <div className="breakdown-grid">
        <FacetBreakdownChart
          mode="coverage"
          eyebrow="Click any bar to cross-filter"
          title="By legal force"
          items={coverage.byLegalForce}
          selectedKey={filters.legalForce}
          onSelectKey={(key) => setFilters((prev) => ({ ...prev, legalForce: key }))}
        />
        <FacetBreakdownChart
          mode="coverage"
          eyebrow="Click any bar to cross-filter"
          title="By theme"
          items={coverage.byTheme}
          selectedKey={filters.theme}
          onSelectKey={(key) => setFilters((prev) => ({ ...prev, theme: key }))}
          initialLimit={8}
        />
      </div>

      <section aria-labelledby="pack-explorer-heading">
        <div className="pack-section-head" style={{ marginBottom: 'var(--space-3)' }}>
          <div>
            <p className="page-eyebrow">Primary-sourced register</p>
            <h2 id="pack-explorer-heading" className="section-title">
              Obligations and pinpoints
            </h2>
          </div>
          <p className="label">
            Click any row to inspect verbatim quote, locator, conditions, exceptions, and SHA-256
          </p>
        </div>

        <div className="pack-explorer-toolbar" data-print-hidden>
          <div className="pack-view-tabs">
            <div className="pack-segmented" role="tablist" aria-label="Explorer view mode">
              <button
                type="button"
                role="tab"
                id="pack-tab-obligations"
                aria-controls="pack-panel-obligations"
                aria-selected={filters.viewMode === 'obligations'}
                tabIndex={filters.viewMode === 'obligations' ? 0 : -1}
                ref={(el) => {
                  if (el) viewTabRefs.current.set('obligations', el);
                  else viewTabRefs.current.delete('obligations');
                }}
                className="pack-segmented-btn"
                onClick={() => switchViewMode('obligations')}
                onKeyDown={(event) => handleViewTabKeyDown(event, 'obligations')}
              >
                <span>Structured obligations</span>
                <span className="pack-pill-count">{structuredRows.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                id="pack-tab-instruments"
                aria-controls="pack-panel-instruments"
                aria-selected={filters.viewMode === 'instruments'}
                tabIndex={filters.viewMode === 'instruments' ? 0 : -1}
                ref={(el) => {
                  if (el) viewTabRefs.current.set('instruments', el);
                  else viewTabRefs.current.delete('instruments');
                }}
                className="pack-segmented-btn"
                onClick={() => switchViewMode('instruments')}
                onKeyDown={(event) => handleViewTabKeyDown(event, 'instruments')}
              >
                <span>All instruments in scope</span>
                <span className="pack-pill-count">{instrumentRows.length}</span>
              </button>
            </div>

            {activeItemKeys.length > 0 ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={toggleExpandAll}
              >
                {allVisibleExpanded ? 'Collapse all rows' : 'Expand all visible'}
              </button>
            ) : null}
          </div>

          <div className="pack-filter-grid">
            <div className="pack-search-wrap">
              <IconSearch size={16} className="pack-search-icon" />
              <input
                ref={searchInputRef}
                type="search"
                value={filters.query}
                onChange={(event) =>
                  setFilters((prev) => ({ ...prev, query: event.target.value }))
                }
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return;
                  if (filters.query !== '') {
                    setFilters((prev) => ({ ...prev, query: '' }));
                  } else {
                    event.currentTarget.blur();
                  }
                }}
                placeholder="Search title, actor, action, verbatim quote, pinpoint, conditions, exceptions…"
                aria-label="Search obligations and instruments"
                className="input pack-search-input"
              />
              {filters.query ? (
                <button
                  type="button"
                  className="pack-search-clear"
                  aria-label="Clear pack search"
                  onClick={clearSearchAndRefocus}
                >
                  <IconX size={14} />
                </button>
              ) : null}
            </div>

            <select
              aria-label="Filter by jurisdiction"
              className="select"
              value={filters.jurisdiction ?? ''}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  jurisdiction: event.target.value || null,
                }))
              }
            >
              <option value="">All jurisdictions</option>
              {facets.jurisdictions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({opt.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by legal force"
              className="select"
              value={filters.legalForce ?? ''}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  legalForce: event.target.value || null,
                }))
              }
            >
              <option value="">All legal forces</option>
              {facets.legalForces.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({opt.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by modality"
              className="select"
              value={filters.modality ?? ''}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  modality: event.target.value || null,
                }))
              }
            >
              <option value="">All modalities</option>
              {facets.modalities.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({opt.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by theme"
              className="select"
              value={filters.theme ?? ''}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  theme: event.target.value || null,
                }))
              }
            >
              <option value="">All themes</option>
              {facets.themes.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({opt.count})
                </option>
              ))}
            </select>
          </div>

          <div className="pack-filter-status">
            <span className="tabular" aria-live="polite">
              Showing{' '}
              <strong>
                {filters.viewMode === 'obligations'
                  ? filteredObligations.length
                  : filteredInstruments.length}
              </strong>{' '}
              of{' '}
              {filters.viewMode === 'obligations'
                ? `${structuredRows.length} structured obligations`
                : `${instrumentRows.length} instruments in scope`}
            </span>

            {hasActiveFilters ? (
              <div className="pack-active-chips">
                {filters.jurisdiction ? (
                  <button
                    type="button"
                    className="pack-active-chip"
                    onClick={() => setFilters((prev) => ({ ...prev, jurisdiction: null }))}
                  >
                    <span>Jurisdiction: {getJurisdictionShortLabel(filters.jurisdiction)}</span>
                    <IconX size={12} />
                  </button>
                ) : null}
                {filters.legalForce ? (
                  <button
                    type="button"
                    className="pack-active-chip"
                    onClick={() => setFilters((prev) => ({ ...prev, legalForce: null }))}
                  >
                    <span>Force: {getLegalForceLabel(filters.legalForce)}</span>
                    <IconX size={12} />
                  </button>
                ) : null}
                {filters.modality ? (
                  <button
                    type="button"
                    className="pack-active-chip"
                    onClick={() => setFilters((prev) => ({ ...prev, modality: null }))}
                  >
                    <span>Modality: {getModalityLabel(filters.modality)}</span>
                    <IconX size={12} />
                  </button>
                ) : null}
                {filters.theme ? (
                  <button
                    type="button"
                    className="pack-active-chip"
                    onClick={() => setFilters((prev) => ({ ...prev, theme: null }))}
                  >
                    <span>Theme: {getThemeLabel(filters.theme)}</span>
                    <IconX size={12} />
                  </button>
                ) : null}
                <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>
                  Reset filters
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div
          role="tabpanel"
          id={`pack-panel-${filters.viewMode}`}
          aria-labelledby={`pack-tab-${filters.viewMode}`}
        >
        {filters.viewMode === 'obligations' ? (
          filteredObligations.length === 0 ? (
            <div className="pack-empty-state">
              <p className="record-title">
                {structuredRows.length === 0
                  ? 'No granular obligations indexed for this scope yet'
                  : 'No obligations match your current filters'}
              </p>
              <p className="field-hint">
                {structuredRows.length === 0
                  ? 'Switch to All instruments in scope to inspect verbatim scope quotes, legal force, and SHA-256 hashes for every instrument included in this pack.'
                  : 'Clear one or more filters or switch to All instruments in scope.'}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                {hasActiveFilters ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>
                    Reset filters
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setFilters((prev) => ({ ...prev, viewMode: 'instruments' }))}
                >
                  View all instruments in scope ({instrumentRows.length})
                </button>
              </div>
            </div>
          ) : (
            <div className="pack-accordion-list" style={{ marginTop: 'var(--space-4)' }}>
              {filteredObligations.map((row) => {
                const isExpanded = Boolean(expandedKeys[row.key]);
                const panelId = `pack-ob-panel-${row.key}`;
                const railStyle = {
                  '--rail-color': getJurisdictionColorVar(row.jurisdiction),
                } as CSSProperties;
                const modalityTone = getModalityTone(row.modality);

                return (
                  <article
                    key={row.key}
                    className="pack-accordion-item"
                    style={railStyle}
                  >
                    <button
                      type="button"
                      className="pack-accordion-trigger"
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      onClick={() => toggleRow(row.key)}
                    >
                      <div className="pack-accordion-main">
                        <div className="pack-accordion-eyebrow">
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
                          <span className={`pack-modality-tag pack-modality-tag--${modalityTone}`}>
                            {getModalityLabel(row.modality)}
                          </span>
                        </div>
                        <h3 className="pack-accordion-title">{row.policy.title}</h3>
                        <p className="pack-accordion-summary">
                          <strong>{row.actor}:</strong> {row.action}
                        </p>
                        <p className="pack-accordion-locator">
                          Pinpoint: {row.locator} · SHA-256 {row.sourceContentHash.slice(0, 12)}…
                        </p>
                      </div>
                      <span className="pack-accordion-chevron" aria-hidden="true">
                        {isExpanded ? <IconChevronDown size={18} /> : <IconChevronRight size={18} />}
                      </span>
                    </button>

                    {isExpanded ? (
                      <div id={panelId} className="pack-accordion-panel">
                        {row.quote ? (
                          <blockquote className="source-quote">&ldquo;{row.quote}&rdquo;</blockquote>
                        ) : null}

                        <div className="pack-detail-grid">
                          <div className="pack-detail-block">
                            <span className="label">Pinpoint or locator</span>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                fontSize: 'var(--type-meta)',
                              }}
                            >
                              <IconMapPin size={14} />
                              <span>{row.locator}</span>
                            </span>
                          </div>

                          <div className="pack-detail-block">
                            <span className="label">Source content SHA-256</span>
                            <div className="pack-hash-row">
                              <code className="pack-hash-code">{row.sourceContentHash}</code>
                              <button
                                type="button"
                                className="pack-copy-btn"
                                onClick={() => handleCopy(`hash-${row.key}`, row.sourceContentHash)}
                              >
                                {isCopied(`hash-${row.key}`) ? (
                                  <IconCheck size={12} />
                                ) : (
                                  <IconCopy size={12} />
                                )}
                                <span>
                                  {isCopied(`hash-${row.key}`) ? 'Copied' : 'Copy SHA-256'}
                                </span>
                              </button>
                            </div>
                          </div>

                          {row.conditions.length > 0 ? (
                            <div className="pack-detail-block">
                              <span className="label">Conditions</span>
                              <ul className="pack-detail-list">
                                {row.conditions.map((condition, idx) => (
                                  <li key={`${row.key}-cond-${idx}`}>{condition}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}

                          {row.exceptions.length > 0 ? (
                            <div className="pack-detail-block">
                              <span className="label">Exceptions</span>
                              <ul className="pack-detail-list">
                                {row.exceptions.map((exception, idx) => (
                                  <li key={`${row.key}-exc-${idx}`}>{exception}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}

                          {row.topics.length > 0 ? (
                            <div className="pack-detail-block">
                              <span className="label">Topics</span>
                              <div className="pack-chip-list">
                                {row.topics.map((topic) => (
                                  <span key={`${row.key}-topic-${topic}`} className="pack-chip">
                                    {topic}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          {row.themes.length > 0 ? (
                            <div className="pack-detail-block">
                              <span className="label">Themes</span>
                              <div className="pack-chip-list">
                                {row.themes.map((theme) => (
                                  <span key={`${row.key}-theme-${theme}`} className="pack-chip">
                                    {getThemeLabel(theme)}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </div>

                        <div className="pack-links-bar">
                          <a
                            href={row.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                            className="pack-external-link"
                          >
                            <span>Primary official source</span>
                            <IconExternalLink size={14} />
                          </a>
                          <a
                            href={`https://policai.org/policies/${encodeURIComponent(row.policyId)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                            className="pack-external-link"
                          >
                            <span>View record on policai.org</span>
                            <IconExternalLink size={14} />
                          </a>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )
        ) : filteredInstruments.length === 0 ? (
          <div className="pack-empty-state">
            <p className="record-title">No instruments match your current filters</p>
            <p className="field-hint">Reset or broaden your filters to view instruments in scope.</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>
              Reset filters
            </button>
          </div>
        ) : (
          <div className="pack-accordion-list" style={{ marginTop: 'var(--space-4)' }}>
            {filteredInstruments.map((row) => {
              const isExpanded = Boolean(expandedKeys[row.policy.id]);
              const panelId = `pack-inst-panel-${row.policy.id}`;
              const railStyle = {
                '--rail-color': getJurisdictionColorVar(row.jurisdiction),
              } as CSSProperties;

              return (
                <article
                  key={row.policy.id}
                  className="pack-accordion-item"
                  style={railStyle}
                >
                  <button
                    type="button"
                    className="pack-accordion-trigger"
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    onClick={() => toggleRow(row.policy.id)}
                  >
                    <div className="pack-accordion-main">
                      <div className="pack-accordion-eyebrow">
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
                        <span className="pack-modality-tag pack-modality-tag--neutral">
                          {row.obligationCount > 0
                            ? `${row.obligationCount} structured obligation${row.obligationCount === 1 ? '' : 's'}`
                            : 'Instrument-level scope'}
                        </span>
                      </div>
                      <h3 className="pack-accordion-title">{row.policy.title}</h3>
                      <p className="pack-accordion-locator">
                        Pinpoint: {row.locator} · SHA-256 {row.sourceContentHash.slice(0, 12)}…
                      </p>
                    </div>
                    <span className="pack-accordion-chevron" aria-hidden="true">
                      {isExpanded ? <IconChevronDown size={18} /> : <IconChevronRight size={18} />}
                    </span>
                  </button>

                  {isExpanded ? (
                    <div id={panelId} className="pack-accordion-panel">
                      {row.quote ? (
                        <blockquote className="source-quote">&ldquo;{row.quote}&rdquo;</blockquote>
                      ) : null}

                      <div className="pack-detail-grid">
                        <div className="pack-detail-block">
                          <span className="label">Scope pinpoint</span>
                          <span style={{ fontSize: 'var(--type-meta)' }}>{row.locator}</span>
                        </div>

                        <div className="pack-detail-block">
                          <span className="label">Source content SHA-256</span>
                          <div className="pack-hash-row">
                            <code className="pack-hash-code">{row.sourceContentHash}</code>
                            <button
                              type="button"
                              className="pack-copy-btn"
                              onClick={() =>
                                handleCopy(`inst-hash-${row.policy.id}`, row.sourceContentHash)
                              }
                            >
                              {isCopied(`inst-hash-${row.policy.id}`) ? (
                                <IconCheck size={12} />
                              ) : (
                                <IconCopy size={12} />
                              )}
                              <span>
                                {isCopied(`inst-hash-${row.policy.id}`)
                                  ? 'Copied'
                                  : 'Copy SHA-256'}
                              </span>
                            </button>
                          </div>
                        </div>

                        {row.appliesToLabels.length > 0 ? (
                          <div className="pack-detail-block">
                            <span className="label">Applies to</span>
                            <div className="pack-chip-list">
                              {row.appliesToLabels.map((label) => (
                                <span key={`${row.policy.id}-aud-${label}`} className="pack-chip">
                                  {label}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        {row.themes.length > 0 ? (
                          <div className="pack-detail-block">
                            <span className="label">Themes</span>
                            <div className="pack-chip-list">
                              {row.themes.map((theme) => (
                                <span key={`${row.policy.id}-theme-${theme}`} className="pack-chip">
                                  {getThemeLabel(theme)}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>

                      <div className="pack-links-bar">
                        <a
                          href={row.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          referrerPolicy="no-referrer"
                          className="pack-external-link"
                        >
                          <span>Primary official source</span>
                          <IconExternalLink size={14} />
                        </a>
                        <a
                          href={`https://policai.org/policies/${encodeURIComponent(row.policy.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          referrerPolicy="no-referrer"
                          className="pack-external-link"
                        >
                          <span>View record on policai.org</span>
                          <IconExternalLink size={14} />
                        </a>
                        {row.obligationCount > 0 ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              handleInspectInstrumentObligations(row.policy.title, row.jurisdiction)
                            }
                          >
                            <span>Inspect {row.obligationCount} obligations</span>
                            <IconArrowRight size={14} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
        </div>
      </section>

      <section
        className="pack-credit-cta"
        aria-labelledby="credit-upgrade-heading"
        data-print-hidden
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <p className="page-eyebrow">30-day 100% pack credit · Live workspace upgrade</p>
          <h2 id="credit-upgrade-heading" className="record-title">
            Turn this frozen pack into a continuously drift-monitored workspace
          </h2>
          <p className="pack-kind-desc">
            Apply 100% of your {packKind === 'court_pack' ? 'AUD $249' : 'AUD $495'} pack fee
            toward a Practitioner or Team subscription before{' '}
            <strong>{formatAuditDate(creditExpiresAt)}</strong>. Live workspaces unlock:
          </p>
          <ul className="offering-features" style={{ marginTop: 0 }}>
            <li>
              <IconCheck size={15} />
              <span>
                Persistent human-owned tracking across all 5 readiness states (never automated
                legal verdicts)
              </span>
            </li>
            <li>
              <IconCheck size={15} />
              <span>
                Team RBAC (Viewer, Contributor, Auditor, Owner) and immutable auditor attestation
                trails
              </span>
            </li>
            <li>
              <IconCheck size={15} />
              <span>
                Nightly SHA-256 source drift detection with email and Slack/Teams change digests
              </span>
            </li>
            <li>
              <IconCheck size={15} />
              <span>
                Dedicated Gap &amp; Remediation Register with owners, control IDs, priorities, and
                due dates
              </span>
            </li>
          </ul>
        </div>

        <div className="pack-promo-box">
          {creditPromoCode ? (
            <>
              <span className="label">Your 30-day 100% credit code</span>
              <div className="pack-promo-code-row">
                <code className="pack-promo-code">{creditPromoCode}</code>
                <button
                  type="button"
                  className="pack-copy-btn"
                  onClick={() => handleCopy('promo-code', creditPromoCode)}
                >
                  {isCopied('promo-code') ? <IconCheck size={12} /> : <IconCopy size={12} />}
                  <span>{isCopied('promo-code') ? 'Copied' : 'Copy code'}</span>
                </button>
              </div>
              <p className="field-hint">
                Valid until {formatAuditDate(creditExpiresAt)} ({creditDaysRemaining} days
                remaining).
              </p>
            </>
          ) : (
            <>
              <span className="label">30-day 100% credit eligible</span>
              <p className="field-hint">
                Sign in with <strong>{purchaserEmail}</strong> before{' '}
                <strong>{formatAuditDate(creditExpiresAt)}</strong> to apply your pack credit
                toward a Practitioner or Team workspace.
              </p>
            </>
          )}

          <Link href={upgradeWorkspaceHref} className="btn">
            <span>Upgrade to a workspace</span>
            <IconArrowRight size={16} />
          </Link>
          <Link href="/demo" className="btn btn-secondary">
            Open the sample workspace
          </Link>
        </div>
      </section>
    </div>
  );
}
