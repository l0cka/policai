'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconLock,
  IconPlus,
  IconTrash,
  IconX,
} from '@/components/icons';
import type { TrackerRow } from '@/lib/analytics';
import { copyTextToClipboard } from '@/lib/clipboard';
import { hasMinimumRole, type OrgRole } from '@/lib/roles';
import {
  getJurisdictionColorVar,
  getJurisdictionLabel,
  getLegalForceLabel,
  getModalityLabel,
  getPriorityLabel,
  getReadinessStatusLabel,
  getThemeLabel,
  PRIORITIES,
  type RemediationPriority,
} from '@/lib/taxonomy';
import type {
  AttestationEventRecord,
  EvidenceLink,
  ReadinessStatus,
} from '@/lib/workspace';
import { DriftPanel, type DriftAcknowledgePayload } from './DriftPanel';
import { StatusPill } from './StatusPill';
import './workbench.css';

export interface ObligationSavePayload {
  responseId: string;
  readinessStatus: ReadinessStatus;
  controlRef: string | null;
  priority: RemediationPriority;
  ownerName: string | null;
  dueDate: string | null;
  evidenceLinks: EvidenceLink[];
  controlNotes: string;
  remediationPlan: string;
  attestationNote: string | null;
}

export interface ObligationDrawerProps {
  mode: 'workspace' | 'demo';
  assessmentId: string;
  actorRole: OrgRole;
  archived?: boolean;
  row: TrackerRow | null;
  initialEvents: AttestationEventRecord[];
  onClose: () => void;
  onSave: (payload: ObligationSavePayload) => Promise<void>;
  onAcknowledgeDrift: (payload: DriftAcknowledgePayload) => Promise<void> | void;
  returnFocusTo?: HTMLElement | null;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ALL_STATUSES: readonly ReadinessStatus[] = [
  'not_assessed',
  'evidence_recorded',
  'gap_identified',
  'not_applicable_documented',
  'drift_review_required',
];

export function ObligationDrawer({
  mode,
  assessmentId,
  actorRole,
  archived = false,
  row,
  initialEvents,
  onClose,
  onSave,
  onAcknowledgeDrift,
  returnFocusTo,
}: ObligationDrawerProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  const [readinessStatus, setReadinessStatus] = useState<ReadinessStatus>('not_assessed');
  const [controlRef, setControlRef] = useState<string>('');
  const [priority, setPriority] = useState<RemediationPriority>('medium');
  const [ownerName, setOwnerName] = useState<string>('');
  const [dueDate, setDueDate] = useState<string>('');
  const [evidenceLinks, setEvidenceLinks] = useState<EvidenceLink[]>([]);
  const [controlNotes, setControlNotes] = useState<string>('');
  const [remediationPlan, setRemediationPlan] = useState<string>('');
  const [attestationNote, setAttestationNote] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [historyEvents, setHistoryEvents] = useState<AttestationEventRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const isOpen = row !== null;
  const responseId = row?.response?.id ?? null;

  useEffect(() => {
    if (!row) return;
    setReadinessStatus(row.readinessStatus);
    setControlRef(row.controlRef ?? '');
    setPriority(row.priority);
    setOwnerName(row.ownerName ?? '');
    setDueDate(row.dueDate ?? '');
    setEvidenceLinks(row.response?.evidenceLinks.map((item) => ({ ...item })) ?? []);
    setControlNotes(row.controlNotes);
    setRemediationPlan(row.remediationPlan);
    setAttestationNote('');
    setSaveFeedback(null);
    setCopyState('idle');
  }, [row?.key, row?.response?.updatedAt]);

  useEffect(() => {
    if (!row) {
      setHistoryEvents([]);
      return;
    }
    const matchingInitial = initialEvents.filter(
      (ev) =>
        (row.response && ev.responseId === row.response.id) ||
        ev.obligationId === row.obligationId,
    );
    setHistoryEvents(matchingInitial);

    if (mode !== 'workspace' || !row.response?.id) {
      setHistoryLoading(false);
      return;
    }

    const controller = new AbortController();
    setHistoryLoading(true);
    fetch(
      `/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/responses/${encodeURIComponent(row.response.id)}/history`,
      { signal: controller.signal },
    )
      .then(async (res) => {
        if (!res.ok) return;
        const payload = (await res.json()) as { events?: AttestationEventRecord[] };
        if (Array.isArray(payload.events)) {
          setHistoryEvents(payload.events);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) {
          setHistoryLoading(false);
        }
      });

    return () => controller.abort();
  }, [assessmentId, initialEvents, mode, row?.key, row?.response?.id, row?.response?.updatedAt]);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current =
      returnFocusTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && panelRef.current.contains(active);
      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      const target = returnFocusTo ?? previousFocusRef.current;
      if (target && document.contains(target)) {
        target.focus();
      }
    };
  }, [isOpen, onClose, returnFocusTo]);

  if (!row) return null;

  const editable = !archived && hasMinimumRole(actorRole, 'contributor') && Boolean(responseId);
  const canAttest = hasMinimumRole(actorRole, 'auditor');
  const currentStatusIsDrift = row.readinessStatus === 'drift_review_required';
  const policyMap = new Map([[row.policy.id, row.policy]]);

  async function handleCopyHash() {
    if (!row) return;
    const ok = await copyTextToClipboard(row.sourceContentHash);
    setCopyState(ok ? 'copied' : 'failed');
    window.setTimeout(() => setCopyState('idle'), 1800);
  }

  function addEvidenceRow() {
    setEvidenceLinks((prev) => [...prev, { label: '', url: '' }]);
  }

  function updateEvidenceRow(index: number, field: 'label' | 'url', value: string) {
    setEvidenceLinks((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    );
  }

  function removeEvidenceRow(index: number) {
    setEvidenceLinks((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!row || !responseId || !editable) return;

    const cleanedEvidence: EvidenceLink[] = [];
    for (const item of evidenceLinks) {
      const url = item.url.trim();
      const label = item.label.trim();
      if (!url && !label) continue;
      if (!url) {
        setSaveFeedback({ kind: 'error', text: 'Every evidence link row requires an http(s) URL.' });
        return;
      }
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          throw new Error('Protocol');
        }
      } catch {
        setSaveFeedback({
          kind: 'error',
          text: `Invalid evidence URL: ${url}. Use a full https:// or http:// address.`,
        });
        return;
      }
      cleanedEvidence.push({ label: label || url, url });
    }

    setSaving(true);
    setSaveFeedback(null);
    try {
      await onSave({
        responseId,
        readinessStatus,
        controlRef: controlRef.trim() || null,
        priority,
        ownerName: ownerName.trim() || null,
        dueDate: dueDate || null,
        evidenceLinks: cleanedEvidence,
        controlNotes,
        remediationPlan,
        attestationNote: attestationNote.trim() || null,
      });
      setAttestationNote('');
      setSaveFeedback({
        kind: 'ok',
        text:
          mode === 'demo'
            ? 'Updated sample obligation in your browser session.'
            : 'Saved control fields and updated attestation trail.',
      });
    } catch (error) {
      setSaveFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Unable to save obligation update.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="wb-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panelRef}
        className="wb-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="obligation-drawer-title"
      >
        <div className="wb-drawer-header">
          <div style={{ minWidth: 0 }}>
            <div className="wb-instrument-eyebrow">
              <span
                className="jd-dot"
                style={{ background: getJurisdictionColorVar(row.jurisdiction) }}
                aria-hidden="true"
              />
              <span>{getJurisdictionLabel(row.jurisdiction)}</span>
              <span>{getLegalForceLabel(row.legalForce)}</span>
              <span>{row.isInstrumentLevel ? 'Instrument-level' : getModalityLabel(row.modality)}</span>
            </div>
            <h2 id="obligation-drawer-title" className="record-title">
              {row.policy.title}
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            aria-label="Close obligation drawer"
          >
            <IconX size={16} />
          </button>
        </div>

        <div className="wb-drawer-body">
          <section className="wb-drawer-section" aria-label="Primary source and drift truth">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
              <span className="page-eyebrow">1. Primary source and drift</span>
              <StatusPill status={row.readinessStatus} compact />
            </div>

            <p style={{ fontSize: 'var(--type-ui)', lineHeight: 1.55 }}>
              <strong>{row.actor}:</strong> {row.action}
            </p>

            {row.quote ? (
              <blockquote className="source-quote">
                &ldquo;{row.quote}&rdquo;
                <footer className="wb-cell-sub" style={{ marginTop: '0.4rem' }}>
                  Pinpoint: <strong>{row.locator}</strong>
                </footer>
              </blockquote>
            ) : (
              <p className="wb-cell-sub">Pinpoint: {row.locator}</p>
            )}

            <dl className="wb-props">
              <div className="wb-prop">
                <dt>Obligation ID</dt>
                <dd>
                  <code>{row.obligationId}</code>
                </dd>
              </div>
              <div className="wb-prop">
                <dt>Pinpoint or locator</dt>
                <dd>{row.locator}</dd>
              </div>
              <div className="wb-prop">
                <dt>Jurisdiction</dt>
                <dd>{getJurisdictionLabel(row.jurisdiction)}</dd>
              </div>
              <div className="wb-prop">
                <dt>Legal force</dt>
                <dd>{getLegalForceLabel(row.legalForce)}</dd>
              </div>
            </dl>

            {row.conditions.length > 0 ? (
              <div>
                <p className="label" style={{ marginBottom: '0.25rem' }}>
                  Conditions
                </p>
                <ul className="wb-drawer-list">
                  {row.conditions.map((item, idx) => (
                    <li key={`${item}-${idx}`}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {row.exceptions.length > 0 ? (
              <div>
                <p className="label" style={{ marginBottom: '0.25rem' }}>
                  Exceptions
                </p>
                <ul className="wb-drawer-list">
                  {row.exceptions.map((item, idx) => (
                    <li key={`${item}-${idx}`}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {row.topics.length > 0 || row.themes.length > 0 ? (
              <div className="wb-topic-row">
                {row.themes.map((theme) => (
                  <span key={`theme-${theme}`} className="wb-topic-pill">
                    {getThemeLabel(theme)}
                  </span>
                ))}
                {row.topics.map((topic) => (
                  <span key={`topic-${topic}`} className="wb-topic-pill">
                    {topic}
                  </span>
                ))}
              </div>
            ) : null}

            <div>
              <p className="label" style={{ marginBottom: '0.25rem' }}>
                Pinned primary source SHA-256
              </p>
              <div className="wb-hash-row">
                <code className="wb-hash-full" title={row.sourceContentHash}>
                  {row.sourceContentHash}
                </code>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyHash}
                  aria-label="Copy source SHA-256 hash"
                >
                  {copyState === 'copied' ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  <span>{copyState === 'copied' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p
                role="status"
                aria-live="polite"
                style={{
                  margin: '0.25rem 0 0',
                  minHeight: '1.2em',
                  fontSize: 'var(--type-small)',
                  color: copyState === 'failed' ? 'var(--alarm)' : 'var(--muted-foreground)',
                }}
              >
                {copyState === 'copied'
                  ? 'Copied to clipboard'
                  : copyState === 'failed'
                    ? 'Copy failed'
                    : ''}
              </p>
            </div>

            <div className="drift-links">
              <a
                href={row.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="wb-source-inline-link"
              >
                <span>Primary official source</span>
                <IconExternalLink size={13} />
              </a>
              <a
                href={`https://policai.org/policies/${encodeURIComponent(row.policyId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="wb-source-inline-link"
              >
                <span>Verified record on policai.org</span>
                <IconExternalLink size={13} />
              </a>
            </div>

            {row.activeDriftEvent && !row.activeDriftEvent.acknowledgedAt ? (
              <DriftPanel
                mode={mode}
                assessmentId={assessmentId}
                actorRole={actorRole}
                archived={archived}
                driftEvents={[row.activeDriftEvent]}
                policiesById={policyMap}
                onAcknowledge={onAcknowledgeDrift}
                compact
                heading="Source hash changed for this instrument"
              />
            ) : null}
          </section>

          <section className="wb-drawer-section" aria-label="Human controls and attestation history">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.5rem' }}>
              <span className="page-eyebrow">2. Human controls and history</span>
              {row.response?.attestedAt ? (
                <span className="wb-cell-sub tabular">
                  Last attested {row.response.attestedAt.slice(0, 10)}
                  {row.response.attestedByEmail ? ` by ${row.response.attestedByEmail}` : ''}
                </span>
              ) : null}
            </div>

            {!editable ? (
              <div className="audit-banner wb-lock-note">
                <IconLock size={14} aria-hidden="true" />
                {archived
                  ? 'This assessment is archived and read-only. An auditor or workspace owner can reactivate it to edit internal controls.'
                  : 'Viewer role is read-only. Ask a workspace owner to assign contributor or auditor permissions to edit internal controls.'}
              </div>
            ) : null}

            <form id="obligation-drawer-form" className="wb-form-grid" onSubmit={handleSubmit}>
              <div className="wb-form-row-2">
                <label className="field">
                  <span className="label">Human-owned readiness status</span>
                  <select
                    className="select"
                    value={readinessStatus}
                    onChange={(event) => setReadinessStatus(event.target.value as ReadinessStatus)}
                    disabled={!editable || saving}
                  >
                    {ALL_STATUSES.map((statusOption) => {
                      const auditorLocked =
                        !canAttest &&
                        (statusOption === 'evidence_recorded' ||
                          statusOption === 'not_applicable_documented' ||
                          (currentStatusIsDrift && statusOption !== 'drift_review_required'));
                      return (
                        <option key={statusOption} value={statusOption} disabled={auditorLocked}>
                          {getReadinessStatusLabel(statusOption)}
                          {auditorLocked ? ' (auditor only)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </label>

                <label className="field">
                  <span className="label">Remediation priority</span>
                  <select
                    className="select"
                    value={priority}
                    onChange={(event) => setPriority(event.target.value as RemediationPriority)}
                    disabled={!editable || saving}
                  >
                    {PRIORITIES.map((item) => (
                      <option key={item} value={item}>
                        {getPriorityLabel(item)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="wb-form-row-2">
                <label className="field">
                  <span className="label">Internal control reference</span>
                  <input
                    className="input"
                    type="text"
                    value={controlRef}
                    onChange={(event) => setControlRef(event.target.value)}
                    placeholder="e.g. CTRL-AI-014"
                    maxLength={80}
                    disabled={!editable || saving}
                  />
                </label>

                <label className="field">
                  <span className="label">Assigned owner</span>
                  <input
                    className="input"
                    type="text"
                    value={ownerName}
                    onChange={(event) => setOwnerName(event.target.value)}
                    placeholder="e.g. Chief Privacy Officer"
                    maxLength={120}
                    disabled={!editable || saving}
                  />
                </label>
              </div>

              <label className="field">
                <span className="label">Target remediation due date</span>
                <input
                  className="input"
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  disabled={!editable || saving}
                />
              </label>

              <div className="field">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                  }}
                >
                  <span className="label">Evidence links ({evidenceLinks.length})</span>
                  {editable ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={addEvidenceRow}
                      disabled={saving || evidenceLinks.length >= 20}
                    >
                      <IconPlus size={14} />
                      <span>Add link</span>
                    </button>
                  ) : null}
                </div>

                {evidenceLinks.length === 0 ? (
                  <p className="wb-cell-sub">
                    No evidence URLs linked yet. Attach internal policy, SOP, or ticket links.
                  </p>
                ) : (
                  <div className="wb-evidence-list">
                    {evidenceLinks.map((link, idx) => (
                      <div key={`ev-${idx}`} className="wb-evidence-row">
                        <input
                          className="input"
                          type="text"
                          value={link.label}
                          onChange={(event) => updateEvidenceRow(idx, 'label', event.target.value)}
                          placeholder="Label (e.g. AI Policy v2.1)"
                          maxLength={140}
                          disabled={!editable || saving}
                          aria-label={`Evidence link ${idx + 1} label`}
                        />
                        <input
                          className="input"
                          type="url"
                          value={link.url}
                          onChange={(event) => updateEvidenceRow(idx, 'url', event.target.value)}
                          placeholder="https://intranet.example.com.au/..."
                          maxLength={1000}
                          disabled={!editable || saving}
                          aria-label={`Evidence link ${idx + 1} URL`}
                        />
                        {editable ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => removeEvidenceRow(idx)}
                            disabled={saving}
                            aria-label={`Remove evidence link ${idx + 1}`}
                          >
                            <IconTrash size={14} />
                          </button>
                        ) : link.url ? (
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="wb-source-inline-link"
                          >
                            <span>Open</span>
                            <IconExternalLink size={12} />
                          </a>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <label className="field">
                <span className="label">Control notes</span>
                <textarea
                  className="textarea"
                  value={controlNotes}
                  onChange={(event) => setControlNotes(event.target.value)}
                  placeholder="Document internal control mapping, verification checks, or rationale."
                  maxLength={4000}
                  disabled={!editable || saving}
                />
              </label>

              <label className="field">
                <span className="label">Remediation plan</span>
                <textarea
                  className="textarea"
                  value={remediationPlan}
                  onChange={(event) => setRemediationPlan(event.target.value)}
                  placeholder="Action steps required to close an open gap or verify updated source text."
                  maxLength={2000}
                  disabled={!editable || saving}
                />
              </label>

              <label className="field">
                <span className="label">Attestation log note (appended to immutable trail)</span>
                <input
                  className="input"
                  type="text"
                  value={attestationNote}
                  onChange={(event) => setAttestationNote(event.target.value)}
                  placeholder="e.g. Reviewed court filing checklist against pinned SHA-256"
                  maxLength={500}
                  disabled={!editable || saving}
                />
              </label>

              {saveFeedback ? (
                <div
                  className={
                    saveFeedback.kind === 'error'
                      ? 'audit-banner audit-banner--alarm'
                      : 'audit-banner'
                  }
                  role={saveFeedback.kind === 'error' ? 'alert' : 'status'}
                >
                  {saveFeedback.text}
                </div>
              ) : null}
            </form>

            <div className="wb-drawer-section">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                }}
              >
                <span className="label">
                  Immutable attestation timeline ({historyEvents.length})
                </span>
                {historyLoading ? <span className="wb-cell-sub">Loading full history…</span> : null}
              </div>

              {historyEvents.length === 0 ? (
                <p className="wb-cell-sub">
                  No attestation transitions logged for this obligation yet. Every status transition
                  records the actor, timestamp, note, and pinned SHA-256 fingerprint.
                </p>
              ) : (
                <ol className="wb-timeline">
                  {historyEvents.map((ev) => (
                    <li key={ev.id} className="wb-timeline-item">
                      <div className="wb-timeline-meta tabular">
                        <span>{ev.createdAt.slice(0, 19).replace('T', ' ')}Z</span>
                        <span>{ev.actorEmail ?? 'system'}</span>
                        <code title={ev.sourceContentHash}>
                          {ev.sourceContentHash.slice(0, 10)}…
                        </code>
                      </div>
                      <div style={{ fontSize: 'var(--type-small)' }}>
                        <code>{ev.previousStatus ?? 'initial'}</code> →{' '}
                        <strong>{getReadinessStatusLabel(ev.newStatus)}</strong>
                      </div>
                      {ev.note ? <p className="wb-timeline-note">{ev.note}</p> : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        </div>

        <div className="wb-drawer-footer">
          <span className="wb-cell-sub">
            Internal readiness record only; not legal advice.
          </span>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Close
            </button>
            {editable ? (
              <button
                type="submit"
                form="obligation-drawer-form"
                className="btn btn-sm"
                disabled={saving}
              >
                {saving
                  ? 'Saving…'
                  : mode === 'demo'
                    ? 'Update sample record'
                    : 'Save & record'}
              </button>
            ) : null}
          </div>
        </div>
      </aside>
    </div>
  );
}
