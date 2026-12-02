'use client';

import './viz.css';

export type ReadinessStatusKey =
  | 'evidence_recorded'
  | 'gap_identified'
  | 'drift_review_required'
  | 'not_applicable_documented'
  | 'not_assessed';

export interface ReadinessCounts {
  total: number;
  evidenceRecorded: number;
  gapIdentified: number;
  driftReviewRequired: number;
  notApplicable: number;
  notAssessed: number;
}

export const READINESS_STATUS_META: ReadonlyArray<{
  key: ReadinessStatusKey;
  label: string;
  shortLabel: string;
  colorVar: string;
  segmentClass: string;
  countKey: keyof Omit<ReadinessCounts, 'total'>;
}> = [
  {
    key: 'evidence_recorded',
    label: 'Evidence recorded',
    shortLabel: 'Evidence',
    colorVar: 'var(--readiness-evidence)',
    segmentClass: 'au-mini-seg--evidence',
    countKey: 'evidenceRecorded',
  },
  {
    key: 'gap_identified',
    label: 'Gap identified',
    shortLabel: 'Gaps',
    colorVar: 'var(--readiness-gap)',
    segmentClass: 'au-mini-seg--gap',
    countKey: 'gapIdentified',
  },
  {
    key: 'drift_review_required',
    label: 'Drift review required',
    shortLabel: 'Drift review',
    colorVar: 'var(--readiness-drift)',
    segmentClass: 'au-mini-seg--drift',
    countKey: 'driftReviewRequired',
  },
  {
    key: 'not_applicable_documented',
    label: 'Not applicable documented',
    shortLabel: 'Not applicable',
    colorVar: 'var(--readiness-na)',
    segmentClass: 'au-mini-seg--na',
    countKey: 'notApplicable',
  },
  {
    key: 'not_assessed',
    label: 'Not assessed',
    shortLabel: 'Not assessed',
    colorVar: 'var(--readiness-unassessed)',
    segmentClass: 'au-mini-seg--unassessed',
    countKey: 'notAssessed',
  },
];

export interface ReadinessKpiRailProps extends ReadinessCounts {
  selectedStatus?: string | null;
  onSelectStatus?: (status: ReadinessStatusKey | null) => void;
  className?: string;
}

export function ReadinessKpiRail({
  total,
  evidenceRecorded,
  gapIdentified,
  driftReviewRequired,
  notAssessed,
  selectedStatus = null,
  onSelectStatus,
  className,
}: ReadinessKpiRailProps) {
  const evidencePct = total > 0 ? Math.round((evidenceRecorded / total) * 100) : 0;
  const classes = ['kpi-rail', className ?? ''].filter(Boolean).join(' ');

  const renderCell = ({
    label,
    value,
    sub,
    toneClass,
    filterStatus,
  }: {
    label: string;
    value: string;
    sub: string;
    toneClass?: string;
    filterStatus: ReadinessStatusKey | null;
  }) => {
    const active = filterStatus !== null && selectedStatus === filterStatus;
    const interactive = Boolean(onSelectStatus);
    const cellClasses = [
      'kpi-cell',
      interactive ? 'kpi-cell--interactive' : '',
      active ? 'kpi-cell--active' : '',
    ]
      .filter(Boolean)
      .join(' ');

    if (onSelectStatus) {
      return (
        <button
          key={label}
          type="button"
          className={cellClasses}
          aria-pressed={filterStatus === null ? selectedStatus === null : active}
          onClick={() => onSelectStatus(active ? null : filterStatus)}
        >
          <span className="label">{label}</span>
          <span className={`kpi-value ${toneClass ?? ''}`}>{value}</span>
          <span className="kpi-sub">{sub}</span>
        </button>
      );
    }

    return (
      <div key={label} className={cellClasses}>
        <span className="label">{label}</span>
        <span className={`kpi-value ${toneClass ?? ''}`}>{value}</span>
        <span className="kpi-sub">{sub}</span>
      </div>
    );
  };

  return (
    <div className={classes} role="region" aria-label="Readiness summary metrics">
      {renderCell({
        label: 'Total obligations',
        value: String(total),
        sub: 'In scoped register',
        filterStatus: null,
      })}
      {renderCell({
        label: 'Evidence recorded',
        value: `${evidencePct}%`,
        sub: `${evidenceRecorded} of ${total}`,
        toneClass: 'kpi-value--evidence',
        filterStatus: 'evidence_recorded',
      })}
      {renderCell({
        label: 'Open gaps',
        value: String(gapIdentified),
        sub: 'Gap identified',
        toneClass: gapIdentified > 0 ? 'kpi-value--gap' : '',
        filterStatus: 'gap_identified',
      })}
      {renderCell({
        label: 'Drift review',
        value: String(driftReviewRequired),
        sub: 'Source hash changed',
        toneClass: driftReviewRequired > 0 ? 'kpi-value--drift' : '',
        filterStatus: 'drift_review_required',
      })}
      {renderCell({
        label: 'Not assessed',
        value: String(notAssessed),
        sub: 'Pending review',
        filterStatus: 'not_assessed',
      })}
    </div>
  );
}

export interface ReadinessDistributionBarProps extends ReadinessCounts {
  selectedStatus?: string | null;
  onSelectStatus?: (status: ReadinessStatusKey | null) => void;
  showCaption?: boolean;
  className?: string;
}

export function ReadinessDistributionBar({
  total,
  evidenceRecorded,
  gapIdentified,
  driftReviewRequired,
  notApplicable,
  notAssessed,
  selectedStatus = null,
  onSelectStatus,
  showCaption = true,
  className,
}: ReadinessDistributionBarProps) {
  const counts: Omit<ReadinessCounts, 'total'> = {
    evidenceRecorded,
    gapIdentified,
    driftReviewRequired,
    notApplicable,
    notAssessed,
  };
  const denom =
    total > 0
      ? total
      : evidenceRecorded + gapIdentified + driftReviewRequired + notApplicable + notAssessed;
  const classes = ['readiness-bar-wrap', className ?? ''].filter(Boolean).join(' ');

  return (
    <div className={classes}>
      <div
        className="readiness-bar-track"
        role="img"
        aria-label={`Readiness distribution: ${evidenceRecorded} evidence recorded, ${gapIdentified} gaps identified, ${driftReviewRequired} drift review required, ${notApplicable} not applicable documented, ${notAssessed} not assessed`}
      >
        {READINESS_STATUS_META.map((item) => {
          const count = counts[item.countKey];
          if (count <= 0 || denom <= 0) return null;
          const widthPct = (count / denom) * 100;
          return (
            <span
              key={item.key}
              className={`readiness-bar-seg ${item.segmentClass}`}
              style={{ width: `${widthPct}%` }}
            />
          );
        })}
      </div>

      <div className="readiness-legend" role="group" aria-label="Filter by readiness status">
        {READINESS_STATUS_META.map((item) => {
          const count = counts[item.countKey];
          const active = selectedStatus === item.key;
          if (!onSelectStatus) {
            return (
              <span key={item.key} className="readiness-pill" style={{ cursor: 'default' }}>
                <span className="au-status-dot" style={{ background: item.colorVar }} />
                <span>{item.label}</span>
                <span className="readiness-pill-count">{count}</span>
              </span>
            );
          }
          return (
            <button
              key={item.key}
              type="button"
              className="readiness-pill"
              aria-pressed={active}
              onClick={() => onSelectStatus(active ? null : item.key)}
            >
              <span className="au-status-dot" style={{ background: item.colorVar }} />
              <span>{item.label}</span>
              <span className="readiness-pill-count">{count}</span>
            </button>
          );
        })}
      </div>

      {showCaption ? (
        <p className="readiness-caption">
          Statuses record internal audit readiness and primary-source evidence only; they are not
          legal advice or compliance determinations.
        </p>
      ) : null}
    </div>
  );
}
