'use client';

import { AustraliaReadinessMap } from '@/components/viz/AustraliaReadinessMap';
import { FacetBreakdownChart } from '@/components/viz/BreakdownCharts';
import {
  ReadinessDistributionBar,
  ReadinessKpiRail,
  type ReadinessStatusKey,
} from '@/components/viz/ReadinessBar';
import type { DashboardMetrics } from '@/lib/analytics';
import type { AuditCatalogPolicy } from '@/lib/catalog';
import type { OrgRole } from '@/lib/roles';
import { getReadinessStatusLabel } from '@/lib/taxonomy';
import type { AttestationEventRecord, DriftEventRecord } from '@/lib/workspace';
import { DriftPanel, type DriftAcknowledgePayload } from './DriftPanel';

export interface OverviewTrackerJump {
  status?: string;
  jurisdiction?: string;
  legalForce?: string;
  theme?: string;
  search?: string;
}

export interface WorkbenchOverviewTabProps {
  mode: 'workspace' | 'demo';
  assessmentId: string;
  actorRole: OrgRole;
  archived: boolean;
  metrics: DashboardMetrics;
  driftEvents: DriftEventRecord[];
  attestations: AttestationEventRecord[];
  policiesById: ReadonlyMap<string, AuditCatalogPolicy>;
  selectedJurisdiction: string | null;
  onClearJurisdiction: () => void;
  onJumpToTracker: (patch: OverviewTrackerJump) => void;
  onOpenAuditTrail: () => void;
  onAcknowledgeDrift: (payload: DriftAcknowledgePayload) => Promise<void>;
}

export function WorkbenchOverviewTab({
  mode,
  assessmentId,
  actorRole,
  archived,
  metrics,
  driftEvents,
  attestations,
  policiesById,
  selectedJurisdiction,
  onClearJurisdiction,
  onJumpToTracker,
  onOpenAuditTrail,
  onAcknowledgeDrift,
}: WorkbenchOverviewTabProps) {
  return (
    <div className="wb-overview-stack">
      <ReadinessKpiRail
        total={metrics.total}
        evidenceRecorded={metrics.evidenceRecorded}
        gapIdentified={metrics.gapIdentified}
        driftReviewRequired={metrics.driftReviewRequired}
        notApplicable={metrics.notApplicable}
        notAssessed={metrics.notAssessed}
        onSelectStatus={(status: ReadinessStatusKey | null) =>
          onJumpToTracker({ status: status ?? 'all' })
        }
      />

      <div className="wb-overview-submetrics">
        <span className="wb-overview-submetric">
          <span className="label">Human-assessed</span>
          <strong>{metrics.assessedPercent}%</strong>
          <span className="wb-cell-sub tabular">
            ({metrics.assessedCount}/{metrics.total})
          </span>
        </span>
        <span className="wb-overview-submetric">
          <span className="label">Open gaps</span>
          <strong>{metrics.openGapsCount}</strong>
        </span>
        <span
          className={`wb-overview-submetric ${metrics.overdueGapsCount > 0 ? 'wb-overview-submetric--alarm' : ''}`}
        >
          <span className="label">Overdue remediations</span>
          <strong>{metrics.overdueGapsCount}</strong>
        </span>
        <span
          className={`wb-overview-submetric ${metrics.unacknowledgedDriftsCount > 0 ? 'wb-overview-submetric--alarm' : ''}`}
        >
          <span className="label">Unacknowledged drift</span>
          <strong>{metrics.unacknowledgedDriftsCount}</strong>
        </span>
      </div>

      <ReadinessDistributionBar
        total={metrics.total}
        evidenceRecorded={metrics.evidenceRecorded}
        gapIdentified={metrics.gapIdentified}
        driftReviewRequired={metrics.driftReviewRequired}
        notApplicable={metrics.notApplicable}
        notAssessed={metrics.notAssessed}
        onSelectStatus={(status: ReadinessStatusKey | null) =>
          onJumpToTracker({ status: status ?? 'all' })
        }
      />

      <DriftPanel
        mode={mode}
        assessmentId={assessmentId}
        actorRole={actorRole}
        archived={archived}
        driftEvents={driftEvents}
        policiesById={policiesById}
        onAcknowledge={onAcknowledgeDrift}
        onInspectPolicy={(policyId) =>
          onJumpToTracker({ status: 'drift_review_required', search: policyId })
        }
      />

      <AustraliaReadinessMap
        mode="readiness"
        stats={metrics.byJurisdiction}
        selectedJurisdiction={selectedJurisdiction}
        onSelectJurisdiction={(jur) => {
          if (jur) {
            onJumpToTracker({ jurisdiction: jur });
          } else {
            onClearJurisdiction();
          }
        }}
      />

      <div className="breakdown-grid">
        <FacetBreakdownChart
          eyebrow="Regulatory authority"
          title="By legal force"
          items={metrics.byLegalForce}
          mode="readiness"
          onSelectKey={(key) => onJumpToTracker({ legalForce: key ?? 'all' })}
        />
        <FacetBreakdownChart
          eyebrow="Governance domain"
          title="By theme"
          items={metrics.byTheme}
          mode="readiness"
          initialLimit={10}
          onSelectKey={(key) => onJumpToTracker({ theme: key ?? 'all' })}
        />
      </div>

      <section className="wb-overview-stack" aria-label="Recent attestation audit trail">
        <div className="wb-section-head">
          <div>
            <p className="page-eyebrow">Immutable provenance log</p>
            <h2 className="section-title">Recent attestation trail</h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenAuditTrail}
          >
            View full audit trail ({attestations.length + driftEvents.length})
          </button>
        </div>

        {attestations.length === 0 ? (
          <p className="wb-cell-sub">
            No attestation events logged yet. Open any obligation in the tracker to record
            human-owned control evidence or remediation gaps.
          </p>
        ) : (
          <div className="trail-list">
            {attestations.slice(0, 10).map((ev) => {
              const policy = policiesById.get(ev.policyId);
              return (
                <div key={ev.id} className="trail-item">
                  <div className="wb-cell-sub tabular">
                    <div>{ev.createdAt.slice(0, 19).replace('T', ' ')}Z</div>
                    <div>{ev.actorEmail ?? 'system'}</div>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 'var(--type-meta)' }}>
                      {policy?.title ?? ev.policyId}
                    </div>
                    <div className="wb-cell-sub">
                      <code>{ev.obligationId}</code> ·{' '}
                      <code>{ev.previousStatus ?? 'initial'}</code> →{' '}
                      <strong>{getReadinessStatusLabel(ev.newStatus)}</strong>
                    </div>
                    {ev.note ? (
                      <p style={{ fontSize: 'var(--type-small)', marginTop: '0.2rem' }}>
                        {ev.note}
                      </p>
                    ) : null}
                  </div>
                  <code className="wb-hash-code" title={ev.sourceContentHash}>
                    {ev.sourceContentHash.slice(0, 10)}…
                  </code>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
