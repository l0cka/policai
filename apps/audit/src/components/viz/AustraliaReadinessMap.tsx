'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { IconAlertOctagon, IconX } from '@/components/icons';
import {
  ACT_CALLOUT,
  AUSTRALIA_JURISDICTION_ORDER,
  AUSTRALIA_MAP_ATTRIBUTION,
  AUSTRALIA_MAP_VIEWBOX,
  AUSTRALIA_STATE_PATHS,
} from '@/lib/australia-map-paths';
import './viz.css';

export interface JurisdictionMapStat {
  jurisdiction: string;
  label: string;
  policyCount: number;
  obligationCount: number;
  total: number;
  evidenceRecorded: number;
  gapIdentified: number;
  driftReviewRequired: number;
  notApplicable: number;
  notAssessed: number;
  assessedCount: number;
  unacknowledgedDrifts: number;
}

export interface AustraliaReadinessMapProps {
  mode: 'coverage' | 'readiness';
  stats: Record<string, JurisdictionMapStat>;
  selectedJurisdiction?: string | null;
  onSelectJurisdiction?: (jur: string | null) => void;
  title?: string;
  className?: string;
}

const DEFAULT_LABELS: Record<string, string> = {
  federal: 'Federal / Commonwealth',
  nsw: 'New South Wales',
  vic: 'Victoria',
  qld: 'Queensland',
  wa: 'Western Australia',
  sa: 'South Australia',
  tas: 'Tasmania',
  act: 'Australian Capital Territory',
  nt: 'Northern Territory',
};

const JD_COLOR_VARS: Record<string, string> = {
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

function emptyStat(jurisdiction: string): JurisdictionMapStat {
  return {
    jurisdiction,
    label: DEFAULT_LABELS[jurisdiction] ?? jurisdiction.toUpperCase(),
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

function getStat(
  stats: Record<string, JurisdictionMapStat>,
  jurisdiction: string,
): JurisdictionMapStat {
  return (
    stats[jurisdiction] ??
    stats[jurisdiction.toLowerCase()] ??
    stats[jurisdiction.toUpperCase()] ??
    emptyStat(jurisdiction)
  );
}

function aggregateNational(stats: Record<string, JurisdictionMapStat>): JurisdictionMapStat {
  const sum = emptyStat('all');
  sum.label = 'All Australian jurisdictions';
  for (const key of AUSTRALIA_JURISDICTION_ORDER) {
    const item = getStat(stats, key);
    sum.policyCount += item.policyCount;
    sum.obligationCount += item.obligationCount;
    sum.total += item.total;
    sum.evidenceRecorded += item.evidenceRecorded;
    sum.gapIdentified += item.gapIdentified;
    sum.driftReviewRequired += item.driftReviewRequired;
    sum.notApplicable += item.notApplicable;
    sum.notAssessed += item.notAssessed;
    sum.assessedCount += item.assessedCount;
    sum.unacknowledgedDrifts += item.unacknowledgedDrifts;
  }
  return sum;
}

function readinessFillClass(stat: JurisdictionMapStat): string {
  const denom = stat.total > 0 ? stat.total : stat.obligationCount;
  if (denom === 0) return 'au-state-path--empty';
  const completionPct = Math.round(((stat.evidenceRecorded + stat.notApplicable) / denom) * 100);
  if (completionPct <= 0) return 'au-state-fill--r0';
  if (completionPct < 50) return 'au-state-fill--r1';
  if (completionPct < 90) return 'au-state-fill--r2';
  return 'au-state-fill--r3';
}

function coverageFillClass(stat: JurisdictionMapStat, maxCount: number): string {
  const count = stat.obligationCount > 0 ? stat.obligationCount : stat.policyCount;
  if (count === 0) return 'au-state-path--empty';
  if (maxCount <= 0) return 'au-state-fill--c1';
  const ratio = count / maxCount;
  if (ratio <= 0.25) return 'au-state-fill--c1';
  if (ratio <= 0.5) return 'au-state-fill--c2';
  if (ratio <= 0.75) return 'au-state-fill--c3';
  return 'au-state-fill--c4';
}

function MiniReadinessTrack({
  stat,
  mode,
  maxCoverage,
}: {
  stat: JurisdictionMapStat;
  mode: 'coverage' | 'readiness';
  maxCoverage: number;
}) {
  if (mode === 'coverage') {
    const count = stat.obligationCount > 0 ? stat.obligationCount : stat.policyCount;
    const widthPct = maxCoverage > 0 ? Math.min(100, Math.round((count / maxCoverage) * 100)) : 0;
    return (
      <span className="au-mini-bar" aria-hidden="true">
        <span className="au-mini-seg--coverage" style={{ width: `${widthPct}%` }} />
      </span>
    );
  }

  const total = stat.total > 0 ? stat.total : stat.obligationCount;
  if (total === 0) {
    return <span className="au-mini-bar" aria-hidden="true" />;
  }
  const pct = (value: number) => `${(value / total) * 100}%`;
  return (
    <span className="au-mini-bar" aria-hidden="true">
      <span className="au-mini-seg--evidence" style={{ width: pct(stat.evidenceRecorded) }} />
      <span className="au-mini-seg--gap" style={{ width: pct(stat.gapIdentified) }} />
      <span className="au-mini-seg--drift" style={{ width: pct(stat.driftReviewRequired) }} />
      <span className="au-mini-seg--na" style={{ width: pct(stat.notApplicable) }} />
      <span className="au-mini-seg--unassessed" style={{ width: pct(stat.notAssessed) }} />
    </span>
  );
}

export function AustraliaReadinessMap({
  mode,
  stats,
  selectedJurisdiction,
  onSelectJurisdiction,
  title,
  className,
}: AustraliaReadinessMapProps) {
  const [internalSelected, setInternalSelected] = useState<string | null>(null);
  const hatchId = useId();
  const activeJurisdiction =
    selectedJurisdiction !== undefined ? selectedJurisdiction : internalSelected;

  const toggleJurisdiction = (jur: string) => {
    const next = activeJurisdiction === jur ? null : jur;
    if (onSelectJurisdiction) {
      onSelectJurisdiction(next);
    } else {
      setInternalSelected(next);
    }
  };

  const clearSelection = () => {
    if (onSelectJurisdiction) {
      onSelectJurisdiction(null);
    } else {
      setInternalSelected(null);
    }
  };

  const handleStateKeyDown = (event: KeyboardEvent<SVGGElement>, jur: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggleJurisdiction(jur);
    }
  };

  const federalStat = getStat(stats, 'federal');
  const maxStateCoverage = Math.max(
    1,
    ...AUSTRALIA_STATE_PATHS.map((state) => {
      const st = getStat(stats, state.id);
      return st.obligationCount > 0 ? st.obligationCount : st.policyCount;
    }),
  );
  const maxAllCoverage = Math.max(
    maxStateCoverage,
    federalStat.obligationCount > 0 ? federalStat.obligationCount : federalStat.policyCount,
  );

  const inspectedStat = activeJurisdiction
    ? getStat(stats, activeJurisdiction)
    : aggregateNational(stats);
  const inspectedTotal =
    inspectedStat.total > 0 ? inspectedStat.total : inspectedStat.obligationCount;
  const inspectedPct =
    inspectedTotal > 0
      ? Math.round(
          ((inspectedStat.evidenceRecorded + inspectedStat.notApplicable) / inspectedTotal) * 100,
        )
      : 0;

  const actStat = getStat(stats, 'act');
  const actFillClass =
    mode === 'readiness'
      ? readinessFillClass(actStat)
      : coverageFillClass(actStat, maxStateCoverage);
  const actSelected = activeJurisdiction === 'act';
  const actHasDrift = mode === 'readiness' && actStat.unacknowledgedDrifts > 0;

  const heading =
    title ?? (mode === 'readiness' ? 'Jurisdiction readiness & drift map' : 'Australian coverage map');
  const panelClasses = ['au-map-panel', className ?? ''].filter(Boolean).join(' ');

  return (
    <section className={panelClasses} aria-label={heading}>
      <div className="au-map-head">
        <div>
          <p className="page-eyebrow">
            {mode === 'readiness' ? 'Geographic readiness' : 'Catalog footprint'}
          </p>
          <h2 className="section-title">{heading}</h2>
        </div>
        <p className="label">Click Federal or any state to filter</p>
      </div>

      <button
        type="button"
        className="au-map-federal-bar"
        aria-pressed={activeJurisdiction === 'federal'}
        onClick={() => toggleJurisdiction('federal')}
      >
        <span className="au-map-federal-main">
          <span
            className="au-jd-dot"
            style={{ background: JD_COLOR_VARS.federal }}
            aria-hidden="true"
          />
          <span className="au-map-federal-title">Federal / Commonwealth</span>
          <span className="au-map-federal-counts">
            {federalStat.policyCount} instruments · {federalStat.obligationCount} obligations
          </span>
        </span>
        <span className="au-map-federal-right">
          {mode === 'readiness' && federalStat.unacknowledgedDrifts > 0 ? (
            <span className="au-drift-chip">
              <IconAlertOctagon size={12} />
              <span>{federalStat.unacknowledgedDrifts} drift</span>
            </span>
          ) : null}
          <MiniReadinessTrack stat={federalStat} mode={mode} maxCoverage={maxAllCoverage} />
        </span>
      </button>

      <div className="au-map-body">
        <div className="au-map-canvas">
          <svg
            viewBox={AUSTRALIA_MAP_VIEWBOX}
            className="au-map-svg"
            role="img"
            aria-label="Interactive map of Australian states and territories"
          >
            <defs>
              <pattern
                id={hatchId}
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="8"
                  stroke="var(--alarm)"
                  strokeWidth="2"
                  strokeOpacity="0.48"
                />
              </pattern>
            </defs>

            {AUSTRALIA_STATE_PATHS.filter((state) => state.id !== 'act').map((state) => {
              const stat = getStat(stats, state.id);
              const selected = activeJurisdiction === state.id;
              const fillClass =
                mode === 'readiness'
                  ? readinessFillClass(stat)
                  : coverageFillClass(stat, maxStateCoverage);
              const hasDrift = mode === 'readiness' && stat.unacknowledgedDrifts > 0;
              const countText =
                mode === 'readiness'
                  ? `${stat.evidenceRecorded}/${stat.total || stat.obligationCount}`
                  : `${stat.obligationCount || stat.policyCount}`;
              const ariaLabel =
                mode === 'readiness'
                  ? `${state.name}: ${stat.evidenceRecorded} of ${stat.total || stat.obligationCount} obligations with evidence recorded${hasDrift ? `, ${stat.unacknowledgedDrifts} unacknowledged drift alerts` : ''}`
                  : `${state.name}: ${stat.policyCount} instruments, ${stat.obligationCount} obligations`;

              return (
                <g
                  key={state.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected}
                  aria-label={ariaLabel}
                  className="au-state-group"
                  onClick={() => toggleJurisdiction(state.id)}
                  onKeyDown={(event) => handleStateKeyDown(event, state.id)}
                >
                  <path d={state.d} className={`au-state-path ${fillClass}`} />
                  {hasDrift ? (
                    <path
                      d={state.d}
                      fill={`url(#${hatchId})`}
                      className="au-state-drift-overlay"
                    />
                  ) : null}
                  <text x={state.labelX} y={state.labelY - 6} className="au-state-label">
                    {state.code}
                  </text>
                  <text x={state.labelX} y={state.labelY + 8} className="au-state-sublabel">
                    {countText}
                  </text>
                </g>
              );
            })}

            {AUSTRALIA_STATE_PATHS.filter((state) => state.id === 'act').map((actPath) => (
              <path
                key="act-poly"
                d={actPath.d}
                className={`au-state-path ${actFillClass}`}
                pointerEvents="none"
              />
            ))}

            <path d={ACT_CALLOUT.linePath} className="au-act-leader" />
            <circle cx={ACT_CALLOUT.anchorX} cy={ACT_CALLOUT.anchorY} r="3.5" className="au-act-anchor" />

            <g
              role="button"
              tabIndex={0}
              aria-pressed={actSelected}
              aria-label={
                mode === 'readiness'
                  ? `Australian Capital Territory: ${actStat.evidenceRecorded} of ${actStat.total || actStat.obligationCount} obligations with evidence recorded${actHasDrift ? `, ${actStat.unacknowledgedDrifts} unacknowledged drift alerts` : ''}`
                  : `Australian Capital Territory: ${actStat.policyCount} instruments, ${actStat.obligationCount} obligations`
              }
              className="au-state-group"
              onClick={() => toggleJurisdiction('act')}
              onKeyDown={(event) => handleStateKeyDown(event, 'act')}
            >
              <rect
                x={ACT_CALLOUT.chipX}
                y={ACT_CALLOUT.chipY}
                width={ACT_CALLOUT.chipWidth}
                height={ACT_CALLOUT.chipHeight}
                className={`au-act-chip ${actFillClass}`}
              />
              {actHasDrift ? (
                <rect
                  x={ACT_CALLOUT.chipX}
                  y={ACT_CALLOUT.chipY}
                  width={ACT_CALLOUT.chipWidth}
                  height={ACT_CALLOUT.chipHeight}
                  rx={4}
                  ry={4}
                  fill={`url(#${hatchId})`}
                  className="au-state-drift-overlay"
                />
              ) : null}
              <text
                x={ACT_CALLOUT.chipX + ACT_CALLOUT.chipWidth / 2}
                y={ACT_CALLOUT.chipY + 12}
                className="au-state-label"
              >
                ACT
              </text>
              <text
                x={ACT_CALLOUT.chipX + ACT_CALLOUT.chipWidth / 2}
                y={ACT_CALLOUT.chipY + 24}
                className="au-state-sublabel"
              >
                {mode === 'readiness'
                  ? `${actStat.evidenceRecorded}/${actStat.total || actStat.obligationCount}`
                  : `${actStat.obligationCount || actStat.policyCount}`}
              </text>
            </g>
          </svg>

          <div className="au-map-legend" aria-hidden="true">
            {mode === 'readiness' ? (
              <>
                <span className="au-map-legend-item">
                  <span className="au-map-swatch" style={{ background: 'var(--muted)' }} />
                  0%
                </span>
                <span className="au-map-legend-item">
                  <span
                    className="au-map-swatch"
                    style={{ background: 'color-mix(in oklab, var(--primary) 18%, var(--background))' }}
                  />
                  1–49%
                </span>
                <span className="au-map-legend-item">
                  <span
                    className="au-map-swatch"
                    style={{ background: 'color-mix(in oklab, var(--primary) 42%, var(--background))' }}
                  />
                  50–89%
                </span>
                <span className="au-map-legend-item">
                  <span
                    className="au-map-swatch"
                    style={{ background: 'color-mix(in oklab, var(--primary) 75%, var(--background))' }}
                  />
                  90–100%
                </span>
                <span className="au-map-legend-item">
                  <span className="au-map-swatch au-map-swatch--drift" />
                  Drift review
                </span>
              </>
            ) : (
              <>
                <span className="au-map-legend-item">
                  <span className="au-map-swatch" style={{ background: 'var(--muted)' }} />
                  None
                </span>
                <span className="au-map-legend-item">
                  <span
                    className="au-map-swatch"
                    style={{ background: 'color-mix(in oklab, var(--primary) 16%, var(--background))' }}
                  />
                  Low
                </span>
                <span className="au-map-legend-item">
                  <span
                    className="au-map-swatch"
                    style={{ background: 'color-mix(in oklab, var(--primary) 50%, var(--background))' }}
                  />
                  Medium
                </span>
                <span className="au-map-legend-item">
                  <span
                    className="au-map-swatch"
                    style={{ background: 'color-mix(in oklab, var(--primary) 82%, var(--background))' }}
                  />
                  High density
                </span>
              </>
            )}
          </div>
        </div>

        <aside className="au-map-inspector" aria-live="polite">
          <div className="au-map-inspector-head">
            <div>
              <p className="page-eyebrow">
                {activeJurisdiction ? 'Selected jurisdiction' : 'National overview'}
              </p>
              <h3 className="record-title">{inspectedStat.label}</h3>
            </div>
            {activeJurisdiction ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={clearSelection}
                aria-label="Clear jurisdiction filter"
              >
                <IconX size={14} />
                <span>Clear</span>
              </button>
            ) : null}
          </div>

          <div className="au-map-inspector-kpis">
            <div>
              <p className="label">Instruments</p>
              <p className="au-map-inspector-num">{inspectedStat.policyCount}</p>
            </div>
            <div>
              <p className="label">Obligations</p>
              <p className="au-map-inspector-num">{inspectedTotal}</p>
            </div>
          </div>

          {mode === 'readiness' ? (
            <>
              <ul className="au-map-status-list">
                <li className="au-map-status-row">
                  <span className="au-map-status-key">
                    <span
                      className="au-status-dot"
                      style={{ background: 'var(--readiness-evidence)' }}
                    />
                    Evidence recorded
                  </span>
                  <strong className="tabular">{inspectedStat.evidenceRecorded}</strong>
                </li>
                <li className="au-map-status-row">
                  <span className="au-map-status-key">
                    <span
                      className="au-status-dot"
                      style={{ background: 'var(--readiness-gap)' }}
                    />
                    Gap identified
                  </span>
                  <strong className="tabular">{inspectedStat.gapIdentified}</strong>
                </li>
                <li className="au-map-status-row">
                  <span className="au-map-status-key">
                    <span
                      className="au-status-dot"
                      style={{ background: 'var(--readiness-drift)' }}
                    />
                    Drift review required
                  </span>
                  <strong className="tabular">{inspectedStat.driftReviewRequired}</strong>
                </li>
                <li className="au-map-status-row">
                  <span className="au-map-status-key">
                    <span
                      className="au-status-dot"
                      style={{ background: 'var(--readiness-na)' }}
                    />
                    Not applicable
                  </span>
                  <strong className="tabular">{inspectedStat.notApplicable}</strong>
                </li>
                <li className="au-map-status-row">
                  <span className="au-map-status-key">
                    <span
                      className="au-status-dot"
                      style={{ background: 'var(--readiness-unassessed)' }}
                    />
                    Not assessed
                  </span>
                  <strong className="tabular">{inspectedStat.notAssessed}</strong>
                </li>
              </ul>
              <p className="readiness-caption tabular">
                {inspectedPct}% documented (evidence recorded or not applicable documented).
                {inspectedStat.unacknowledgedDrifts > 0
                  ? ` ${inspectedStat.unacknowledgedDrifts} unacknowledged source drift alert(s).`
                  : ''}
              </p>
            </>
          ) : (
            <p className="readiness-caption">
              Primary-sourced instruments and verified structured obligations indexed from
              policai.org. Select any jurisdiction to inspect its catalog footprint.
            </p>
          )}
        </aside>
      </div>

      <div className="au-map-mobile-pills" role="group" aria-label="Jurisdiction quick filter">
        {AUSTRALIA_JURISDICTION_ORDER.map((jur) => {
          const stat = getStat(stats, jur);
          const selected = activeJurisdiction === jur;
          return (
            <button
              key={jur}
              type="button"
              className="au-mobile-pill"
              aria-pressed={selected}
              onClick={() => toggleJurisdiction(jur)}
            >
              <span
                className="au-jd-dot"
                style={{ background: JD_COLOR_VARS[jur] ?? 'var(--primary)' }}
                aria-hidden="true"
              />
              <span>{jur === 'federal' ? 'FED' : jur.toUpperCase()}</span>
              <span className="tabular">{stat.obligationCount || stat.policyCount}</span>
            </button>
          );
        })}
      </div>

      <p className="au-map-attribution">{AUSTRALIA_MAP_ATTRIBUTION}</p>
    </section>
  );
}
