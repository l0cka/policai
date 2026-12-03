'use client';

import { useState, type FormEvent } from 'react';
import { IconAlertOctagon, IconArrowRight, IconExternalLink } from '@/components/icons';
import { hasMinimumRole, type OrgRole } from '@/lib/roles';
import type { AuditCatalogPolicy } from '@/lib/catalog';
import { getJurisdictionLabel, getReadinessStatusLabel } from '@/lib/taxonomy';
import type { AcknowledgedDriftNextStatus, DriftEventRecord } from '@/lib/workspace';
import './workbench.css';

export interface DriftAcknowledgePayload {
  driftEventId: string;
  nextStatus: AcknowledgedDriftNextStatus;
  note: string;
}

export interface DriftPanelProps {
  mode: 'workspace' | 'demo';
  assessmentId: string;
  actorRole: OrgRole;
  archived?: boolean;
  driftEvents: DriftEventRecord[];
  policiesById: ReadonlyMap<string, AuditCatalogPolicy>;
  onAcknowledge: (payload: DriftAcknowledgePayload) => Promise<void> | void;
  compact?: boolean;
  heading?: string;
  onInspectPolicy?: (policyId: string) => void;
}

const NEXT_STATUS_OPTIONS: readonly AcknowledgedDriftNextStatus[] = [
  'evidence_recorded',
  'gap_identified',
  'not_assessed',
  'not_applicable_documented',
];

export function DriftPanel({
  mode,
  actorRole,
  archived = false,
  driftEvents,
  policiesById,
  onAcknowledge,
  compact = false,
  heading,
  onInspectPolicy,
}: DriftPanelProps) {
  const unacknowledged = driftEvents.filter((event) => !event.acknowledgedAt);
  const [nextStatuses, setNextStatuses] = useState<Record<string, AcknowledgedDriftNextStatus>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (unacknowledged.length === 0) {
    return null;
  }

  const canAcknowledge = !archived && hasMinimumRole(actorRole, 'auditor');

  async function handleSubmit(event: FormEvent, driftEventId: string) {
    event.preventDefault();
    if (!canAcknowledge) return;
    const nextStatus = nextStatuses[driftEventId] ?? 'evidence_recorded';
    const note = (notes[driftEventId] ?? '').trim();
    setBusyId(driftEventId);
    setErrors((prev) => {
      const next = { ...prev };
      delete next[driftEventId];
      return next;
    });
    try {
      await onAcknowledge({ driftEventId, nextStatus, note });
      setNotes((prev) => ({ ...prev, [driftEventId]: '' }));
    } catch (error) {
      setErrors((prev) => ({
        ...prev,
        [driftEventId]: error instanceof Error ? error.message : 'Unable to acknowledge drift.',
      }));
    } finally {
      setBusyId(null);
    }
  }

  const panelClasses = ['drift-panel', compact ? 'drift-panel--compact' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <section className={panelClasses} role="alert" aria-label="Unacknowledged regulatory drift">
      <div className="drift-panel-head">
        <div>
          <div className="drift-panel-title-wrap">
            <IconAlertOctagon size={16} />
            <span className="page-eyebrow" style={{ color: 'var(--alarm)' }}>
              Source SHA-256 drift detected · {unacknowledged.length} unacknowledged
            </span>
          </div>
          <h3 className="drift-panel-title">
            {heading ??
              (unacknowledged.length === 1
                ? '1 primary instrument changed since last attestation'
                : `${unacknowledged.length} primary instruments changed since last attestation`)}
          </h3>
        </div>
        <p className="label">
          {mode === 'demo' ? 'Interactive browser preview' : 'Human auditor re-review required'}
        </p>
      </div>

      <div className="drift-card-list">
        {unacknowledged.map((ev) => {
          const policy = policiesById.get(ev.policyId);
          const selectedNextStatus = nextStatuses[ev.id] ?? 'evidence_recorded';
          const noteValue = notes[ev.id] ?? '';
          const errorText = errors[ev.id];
          const isBusy = busyId === ev.id;

          return (
            <article key={ev.id} className="drift-card">
              <div className="drift-card-top">
                <div>
                  <h4 className="drift-card-policy">{policy?.title ?? ev.policyId}</h4>
                  <p className="wb-cell-sub tabular">
                    {policy ? `${getJurisdictionLabel(policy.jurisdiction)} · ` : ''}
                    {ev.affectedObligationCount} obligation
                    {ev.affectedObligationCount === 1 ? '' : 's'} flagged · Detected{' '}
                    {ev.detectedAt.slice(0, 10)}
                  </p>
                </div>
                <span className="status-pill status-pill--drift_review_required status-pill--compact">
                  Drift review required
                </span>
              </div>

              <div className="drift-hash-diff" aria-label="SHA-256 fingerprint diff">
                <span className="label">SHA-256</span>
                <code className="drift-hash-old" title={ev.previousSourceHash}>
                  {ev.previousSourceHash.slice(0, 12)}…
                </code>
                <IconArrowRight size={13} />
                <code className="drift-hash-new" title={ev.newSourceHash}>
                  {ev.newSourceHash.slice(0, 12)}…
                </code>
              </div>

              {ev.diffSummary &&
              (ev.diffSummary.added.length > 0 ||
                ev.diffSummary.modified.length > 0 ||
                ev.diffSummary.removed.length > 0) ? (
                <div className="drift-clause-diff" aria-label="Section-level clause diff">
                  <div className="drift-clause-diff-head">
                    <span className="label">Changed sections</span>
                    <span className="drift-clause-counts tabular">
                      {ev.diffSummary.added.length > 0 ? `+${ev.diffSummary.added.length} added` : null}
                      {ev.diffSummary.added.length > 0 &&
                      (ev.diffSummary.modified.length > 0 || ev.diffSummary.removed.length > 0)
                        ? ' · '
                        : null}
                      {ev.diffSummary.modified.length > 0
                        ? `~${ev.diffSummary.modified.length} modified`
                        : null}
                      {ev.diffSummary.modified.length > 0 && ev.diffSummary.removed.length > 0
                        ? ' · '
                        : null}
                      {ev.diffSummary.removed.length > 0
                        ? `-${ev.diffSummary.removed.length} removed`
                        : null}
                    </span>
                  </div>
                  <ul className="drift-clause-list">
                    {ev.diffSummary.modified.slice(0, 5).map((change, idx) => (
                      <li key={`mod-${change.locator}-${idx}`} className="drift-clause-item drift-clause-item--modified">
                        <div className="drift-clause-item-head">
                          <span className="drift-clause-badge drift-clause-badge--modified">Modified</span>
                          <span className="drift-clause-locator">{change.locator}</span>
                          {change.headingPath.length > 0 ? (
                            <span className="drift-clause-path">{change.headingPath.join(' › ')}</span>
                          ) : null}
                        </div>
                        {change.previousExcerpt ? (
                          <p className="drift-clause-excerpt drift-clause-excerpt--old">
                            Previous: {change.previousExcerpt}
                          </p>
                        ) : null}
                        {change.newExcerpt ? (
                          <p className="drift-clause-excerpt">Updated: {change.newExcerpt}</p>
                        ) : null}
                      </li>
                    ))}
                    {ev.diffSummary.added.slice(0, 5).map((change, idx) => (
                      <li key={`add-${change.locator}-${idx}`} className="drift-clause-item drift-clause-item--added">
                        <div className="drift-clause-item-head">
                          <span className="drift-clause-badge drift-clause-badge--added">Added</span>
                          <span className="drift-clause-locator">{change.locator}</span>
                          {change.headingPath.length > 0 ? (
                            <span className="drift-clause-path">{change.headingPath.join(' › ')}</span>
                          ) : null}
                        </div>
                        {change.newExcerpt ? (
                          <p className="drift-clause-excerpt">{change.newExcerpt}</p>
                        ) : null}
                      </li>
                    ))}
                    {ev.diffSummary.removed.slice(0, 5).map((change, idx) => (
                      <li key={`rem-${change.locator}-${idx}`} className="drift-clause-item drift-clause-item--removed">
                        <div className="drift-clause-item-head">
                          <span className="drift-clause-badge drift-clause-badge--removed">Removed</span>
                          <span className="drift-clause-locator">{change.locator}</span>
                          {change.headingPath.length > 0 ? (
                            <span className="drift-clause-path">{change.headingPath.join(' › ')}</span>
                          ) : null}
                        </div>
                        {change.previousExcerpt ? (
                          <p className="drift-clause-excerpt drift-clause-excerpt--old">
                            {change.previousExcerpt}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="drift-links">
                <a
                  href={`https://policai.org/policies/${encodeURIComponent(ev.policyId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="wb-source-inline-link"
                >
                  <span>Inspect change on policai.org</span>
                  <IconExternalLink size={13} />
                </a>
                {policy?.sourceUrl ? (
                  <a
                    href={policy.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="wb-source-inline-link"
                  >
                    <span>Primary official source</span>
                    <IconExternalLink size={13} />
                  </a>
                ) : null}
                {onInspectPolicy ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onInspectPolicy(ev.policyId)}
                  >
                    Filter affected obligations
                  </button>
                ) : null}
              </div>

              {canAcknowledge ? (
                <form className="drift-ack-form" onSubmit={(event) => handleSubmit(event, ev.id)}>
                  <div className="drift-ack-row">
                    <label className="field">
                      <span className="label">Post-review readiness status</span>
                      <select
                        className="select"
                        value={selectedNextStatus}
                        onChange={(event) =>
                          setNextStatuses((prev) => ({
                            ...prev,
                            [ev.id]: event.target.value as AcknowledgedDriftNextStatus,
                          }))
                        }
                        disabled={isBusy}
                      >
                        {NEXT_STATUS_OPTIONS.map((statusOption) => (
                          <option key={statusOption} value={statusOption}>
                            {getReadinessStatusLabel(statusOption)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span className="label">Auditor review note</span>
                      <input
                        className="input"
                        type="text"
                        value={noteValue}
                        onChange={(event) =>
                          setNotes((prev) => ({ ...prev, [ev.id]: event.target.value }))
                        }
                        placeholder="Verified updated wording against internal AI controls"
                        maxLength={500}
                        disabled={isBusy}
                      />
                    </label>

                    <button type="submit" className="btn" disabled={isBusy}>
                      {isBusy ? 'Recording…' : 'Acknowledge & re-attest'}
                    </button>
                  </div>
                  {errorText ? (
                    <p className="drift-feedback" role="alert">
                      {errorText}
                    </p>
                  ) : null}
                </form>
              ) : (
                <p className="wb-cell-sub">
                  {archived
                    ? 'This assessment is archived. Reactivate it to acknowledge source drift and update pinned hashes.'
                    : 'Auditor or workspace owner role is required to acknowledge source drift and update pinned hashes.'}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
