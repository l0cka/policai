'use client';

import { useState } from 'react';
import './viz.css';

export interface FacetBreakdownItem {
  key: string;
  label: string;
  total: number;
  evidenceRecorded: number;
  gapIdentified: number;
  driftReviewRequired: number;
  notApplicable: number;
  notAssessed: number;
}

export interface FacetBreakdownChartProps {
  title: string;
  eyebrow?: string;
  items: FacetBreakdownItem[];
  mode?: 'readiness' | 'coverage';
  selectedKey?: string | null;
  onSelectKey?: (key: string | null) => void;
  initialLimit?: number;
  emptyMessage?: string;
  className?: string;
}

export function FacetBreakdownChart({
  title,
  eyebrow,
  items,
  mode = 'readiness',
  selectedKey = null,
  onSelectKey,
  initialLimit = 8,
  emptyMessage = 'No items in current scope.',
  className,
}: FacetBreakdownChartProps) {
  const [expanded, setExpanded] = useState(false);
  const canExpand = items.length > initialLimit;
  const visibleItems = expanded || !canExpand ? items : items.slice(0, initialLimit);
  const maxTotal = Math.max(1, ...items.map((item) => item.total));
  const panelClasses = ['breakdown-panel', className ?? ''].filter(Boolean).join(' ');

  return (
    <section className={panelClasses} aria-label={title}>
      <div>
        {eyebrow ? <p className="page-eyebrow">{eyebrow}</p> : null}
        <h3 className="section-title">{title}</h3>
      </div>

      {visibleItems.length === 0 ? (
        <p className="readiness-caption">{emptyMessage}</p>
      ) : (
        <div className="breakdown-list">
          {visibleItems.map((item) => {
            const active = selectedKey === item.key;
            const scaleRatio = item.total / maxTotal;
            const segWidth = (count: number) =>
              item.total > 0 ? `${(count / item.total) * scaleRatio * 100}%` : '0%';
            const countLabel =
              mode === 'readiness'
                ? `${item.evidenceRecorded}/${item.total}`
                : String(item.total);

            const content = (
              <>
                <span className="breakdown-label" title={item.label}>
                  {item.label}
                </span>
                <span className="breakdown-track" aria-hidden="true">
                  {mode === 'readiness' ? (
                    <>
                      <span
                        className="au-mini-seg--evidence"
                        style={{ width: segWidth(item.evidenceRecorded) }}
                      />
                      <span
                        className="au-mini-seg--gap"
                        style={{ width: segWidth(item.gapIdentified) }}
                      />
                      <span
                        className="au-mini-seg--drift"
                        style={{ width: segWidth(item.driftReviewRequired) }}
                      />
                      <span
                        className="au-mini-seg--na"
                        style={{ width: segWidth(item.notApplicable) }}
                      />
                      <span
                        className="au-mini-seg--unassessed"
                        style={{ width: segWidth(item.notAssessed) }}
                      />
                    </>
                  ) : (
                    <span
                      className="au-mini-seg--coverage"
                      style={{ width: `${scaleRatio * 100}%` }}
                    />
                  )}
                </span>
                <span className="breakdown-count">{countLabel}</span>
              </>
            );

            if (!onSelectKey) {
              return (
                <div key={item.key} className="breakdown-row breakdown-row--static">
                  {content}
                </div>
              );
            }

            return (
              <button
                key={item.key}
                type="button"
                className="breakdown-row"
                aria-pressed={active}
                onClick={() => onSelectKey(active ? null : item.key)}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}

      {canExpand ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm breakdown-toggle"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      ) : null}
    </section>
  );
}
