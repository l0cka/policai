'use client';

import { useMemo, useState } from 'react';
import {
  IconAlertOctagon,
  IconClock,
  IconDownload,
  IconPrinter,
} from '@/components/icons';
import {
  isDueWithinDays,
  isOpenGapRow,
  sortGapRows,
  type TrackerRow,
} from '@/lib/analytics';
import {
  getJurisdictionLabel,
  getLegalForceLabel,
  getPriorityLabel,
} from '@/lib/taxonomy';
import { StatusPill } from './StatusPill';
import './workbench.css';

export interface GapRegisterProps {
  mode: 'workspace' | 'demo';
  assessmentId: string;
  rows: readonly TrackerRow[];
  todayDate: string;
  onOpenRow: (row: TrackerRow, triggerEl?: HTMLElement | null) => void;
  onExportCsv?: () => void;
  onPrintBrief?: () => void;
}

type QuickGapFilter = 'all' | 'overdue' | 'drift' | 'critical_high' | 'unassigned';

const JD_COLOR_VARS: Readonly<Record<string, string>> = {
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

export function GapRegister({
  mode,
  assessmentId,
  rows,
  todayDate,
  onOpenRow,
  onExportCsv,
  onPrintBrief,
}: GapRegisterProps) {
  const [quickFilter, setQuickFilter] = useState<QuickGapFilter>('all');

  const allOpenRows = useMemo(() => rows.filter(isOpenGapRow), [rows]);

  const counts = useMemo(() => {
    let openGaps = 0;
    let driftPending = 0;
    let overdue = 0;
    let criticalHigh = 0;
    let unassigned = 0;
    for (const row of allOpenRows) {
      if (row.readinessStatus === 'gap_identified') openGaps += 1;
      if (row.readinessStatus === 'drift_review_required') driftPending += 1;
      if (row.dueDate !== null && row.dueDate < todayDate) overdue += 1;
      if (row.priority === 'critical' || row.priority === 'high') criticalHigh += 1;
      if (!row.ownerName || !row.ownerName.trim()) unassigned += 1;
    }
    return { openGaps, driftPending, overdue, criticalHigh, unassigned };
  }, [allOpenRows, todayDate]);

  const filteredRows = useMemo(() => {
    const matched = allOpenRows.filter((row) => {
      switch (quickFilter) {
        case 'overdue':
          return row.dueDate !== null && row.dueDate < todayDate;
        case 'drift':
          return row.readinessStatus === 'drift_review_required';
        case 'critical_high':
          return row.priority === 'critical' || row.priority === 'high';
        case 'unassigned':
          return !row.ownerName || !row.ownerName.trim();
        default:
          return true;
      }
    });
    return sortGapRows(matched);
  }, [allOpenRows, quickFilter, todayDate]);

  const buckets = useMemo(() => {
    const driftOrOverdue: TrackerRow[] = [];
    const dueWithin30: TrackerRow[] = [];
    const scheduledOrUnscheduled: TrackerRow[] = [];

    for (const row of filteredRows) {
      const overdue = row.dueDate !== null && row.dueDate < todayDate;
      if (row.readinessStatus === 'drift_review_required' || overdue) {
        driftOrOverdue.push(row);
      } else if (isDueWithinDays(row.dueDate, 30, todayDate)) {
        dueWithin30.push(row);
      } else {
        scheduledOrUnscheduled.push(row);
      }
    }

    return {
      driftOrOverdue: sortGapRows(driftOrOverdue),
      dueWithin30: sortGapRows(dueWithin30),
      scheduledOrUnscheduled: sortGapRows(scheduledOrUnscheduled),
    };
  }, [filteredRows, todayDate]);

  const quickFilters: { key: QuickGapFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All action items', count: allOpenRows.length },
    { key: 'overdue', label: 'Overdue', count: counts.overdue },
    { key: 'drift', label: 'Drift review', count: counts.driftPending },
    { key: 'critical_high', label: 'Critical & High', count: counts.criticalHigh },
    { key: 'unassigned', label: 'Unassigned', count: counts.unassigned },
  ];

  function renderBucket(
    title: string,
    eyebrow: string,
    items: TrackerRow[],
    alarmHead = false,
  ) {
    if (items.length === 0) return null;
    return (
      <section className="gap-bucket" aria-label={title}>
        <div className={`gap-bucket-head ${alarmHead ? 'gap-bucket-head--alarm' : ''}`}>
          <div>
            <p className="page-eyebrow">{eyebrow}</p>
            <h3 className="section-title">{title}</h3>
          </div>
          <span className="label tabular">{items.length} item{items.length === 1 ? '' : 's'}</span>
        </div>

        <div className="gap-row-list">
          {items.map((row) => {
            const overdue = row.dueDate !== null && row.dueDate < todayDate;
            const railColor = JD_COLOR_VARS[row.jurisdiction] ?? 'var(--primary)';
            return (
              <button
                key={row.key}
                type="button"
                className="gap-row-btn"
                style={{ '--rail-color': railColor } as React.CSSProperties}
                onClick={(event) => onOpenRow(row, event.currentTarget)}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="wb-instrument-eyebrow">
                    <span
                      className="jd-dot"
                      style={{ background: railColor }}
                      aria-hidden="true"
                    />
                    <span>{getJurisdictionLabel(row.jurisdiction)}</span>
                    <span>·</span>
                    <span>{getLegalForceLabel(row.legalForce)}</span>
                    {row.controlRef ? (
                      <>
                        <span>·</span>
                        <span className="control-ref-badge">{row.controlRef}</span>
                      </>
                    ) : null}
                  </div>
                  <div className="wb-instrument-title" style={{ marginTop: '0.2rem' }}>
                    {row.policy.title}
                  </div>
                  <div className="wb-obligation-line" style={{ marginTop: '0.2rem' }}>
                    <span className="wb-obligation-actor">{row.actor}:</span>
                    <span>{row.action}</span>
                  </div>
                  {row.remediationPlan ? (
                    <p className="wb-cell-sub" style={{ marginTop: '0.25rem' }}>
                      Plan: {row.remediationPlan.slice(0, 140)}
                      {row.remediationPlan.length > 140 ? '…' : ''}
                    </p>
                  ) : null}
                </div>

                <div className="wb-cell-stack">
                  <StatusPill status={row.readinessStatus} compact />
                  <span className={`priority-tag priority-tag--${row.priority}`}>
                    {getPriorityLabel(row.priority)}
                  </span>
                </div>

                <div className="wb-cell-stack">
                  <span style={{ fontSize: 'var(--type-meta)', fontWeight: 600 }}>
                    {row.ownerName || 'Unassigned'}
                  </span>
                  <span className="wb-cell-sub tabular">
                    {row.response?.evidenceLinks.length ?? 0} evidence link
                    {(row.response?.evidenceLinks.length ?? 0) === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="wb-cell-stack">
                  {row.dueDate ? (
                    <span className="tabular" style={{ fontSize: 'var(--type-meta)' }}>
                      Due {row.dueDate}
                    </span>
                  ) : (
                    <span className="wb-cell-sub">No due date</span>
                  )}
                  {overdue ? (
                    <span className="overdue-flag">
                      <IconClock size={12} />
                      <span>Overdue</span>
                    </span>
                  ) : null}
                  {row.readinessStatus === 'drift_review_required' ? (
                    <span className="overdue-flag">
                      <IconAlertOctagon size={12} />
                      <span>Source changed</span>
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <div className="wb-overview-stack">
      <div className="gap-kpi-strip" role="region" aria-label="Gap and remediation summary metrics">
        <div className="kpi-cell">
          <span className="label">Open gaps</span>
          <span className={`kpi-value ${counts.openGaps > 0 ? 'kpi-value--gap' : ''}`}>
            {counts.openGaps}
          </span>
          <span className="kpi-sub">Gap identified</span>
        </div>
        <div className="kpi-cell">
          <span className="label">Drift pending</span>
          <span className={`kpi-value ${counts.driftPending > 0 ? 'kpi-value--drift' : ''}`}>
            {counts.driftPending}
          </span>
          <span className="kpi-sub">Re-review required</span>
        </div>
        <div className="kpi-cell">
          <span className="label">Overdue</span>
          <span className={`kpi-value ${counts.overdue > 0 ? 'kpi-value--drift' : ''}`}>
            {counts.overdue}
          </span>
          <span className="kpi-sub">Past target date</span>
        </div>
        <div className="kpi-cell">
          <span className="label">Critical / High</span>
          <span className={`kpi-value ${counts.criticalHigh > 0 ? 'kpi-value--gap' : ''}`}>
            {counts.criticalHigh}
          </span>
          <span className="kpi-sub">Priority remediation</span>
        </div>
        <div className="kpi-cell">
          <span className="label">Unassigned</span>
          <span className="kpi-value">{counts.unassigned}</span>
          <span className="kpi-sub">Needs control owner</span>
        </div>
      </div>

      <div className="gap-toolbar">
        <div className="gap-quick-pills" role="group" aria-label="Quick gap filters">
          {quickFilters.map((pill) => (
            <button
              key={pill.key}
              type="button"
              className="readiness-pill"
              aria-pressed={quickFilter === pill.key}
              onClick={() => setQuickFilter(pill.key)}
            >
              <span>{pill.label}</span>
              <span className="readiness-pill-count">{pill.count}</span>
            </button>
          ))}
        </div>

        <div className="wb-export-group" data-print-hidden>
          {mode === 'workspace' ? (
            <>
              <a
                href={`/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/export?format=csv&view=gaps`}
                className="btn btn-secondary btn-sm"
              >
                <IconDownload size={14} />
                <span>Export Gap Register CSV</span>
              </a>
              <a
                href={`/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/export?format=html&view=gaps`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <IconPrinter size={14} />
                <span>Print Gap Brief</span>
              </a>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onExportCsv}
              >
                <IconDownload size={14} />
                <span>Export Gap Register CSV</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onPrintBrief}
              >
                <IconPrinter size={14} />
                <span>Print Gap Brief</span>
              </button>
            </>
          )}
        </div>
      </div>

      {filteredRows.length === 0 ? (
        <div className="ws-empty-state">
          {allOpenRows.length === 0
            ? 'No open gaps or pending drift reviews in this assessment.'
            : 'No open items match the active quick filter.'}
        </div>
      ) : (
        <>
          {renderBucket(
            'Drift & Overdue',
            'Immediate attention',
            buckets.driftOrOverdue,
            true,
          )}
          {renderBucket(
            'Due within 30 days',
            'Upcoming remediation window',
            buckets.dueWithin30,
          )}
          {renderBucket(
            'Scheduled / Unscheduled',
            'Tracked remediation backlog',
            buckets.scheduledOrUnscheduled,
          )}
        </>
      )}
    </div>
  );
}
