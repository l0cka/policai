'use client';

import { useMemo, useState } from 'react';
import type { OrgRole } from '@/lib/auth';
import type { AuditCatalogPolicy, AuditObligation } from '@/lib/catalog';
import {
  READINESS_STATUSES,
  type ObligationResponseRecord,
  type ReadinessStatus,
} from '@/lib/workspace';

interface ObligationRegisterProps {
  assessmentId: string;
  actorRole: OrgRole;
  policies: AuditCatalogPolicy[];
  obligations: AuditObligation[];
  initialResponses: ObligationResponseRecord[];
}

const STATUS_LABELS: Readonly<Record<ReadinessStatus, string>> = {
  not_assessed: 'Not assessed',
  evidence_recorded: 'Evidence recorded',
  gap_identified: 'Gap identified',
  not_applicable_documented: 'Not applicable (documented)',
  drift_review_required: 'Drift review required',
};

const AUDITOR_ROLES = new Set<OrgRole>(['owner', 'auditor']);
const CONTRIBUTOR_ROLES = new Set<OrgRole>(['owner', 'auditor', 'contributor']);

export function ObligationRegister({
  assessmentId,
  actorRole,
  policies,
  obligations,
  initialResponses,
}: ObligationRegisterProps) {
  const [responses, setResponses] = useState<ObligationResponseRecord[]>(initialResponses);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modalityFilter, setModalityFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [draftStatus, setDraftStatus] = useState<ReadinessStatus>('not_assessed');
  const [draftOwner, setDraftOwner] = useState<string>('');
  const [draftDueDate, setDraftDueDate] = useState<string>('');
  const [draftNotes, setDraftNotes] = useState<string>('');
  const [draftEvidence, setDraftEvidence] = useState<string>('');
  const [draftAttestationNote, setDraftAttestationNote] = useState<string>('');

  const policyById = useMemo(
    () => new Map(policies.map((policy) => [policy.id, policy])),
    [policies],
  );
  const obligationById = useMemo(
    () => new Map(obligations.map((item) => [item.id, item])),
    [obligations],
  );

  const canEdit = CONTRIBUTOR_ROLES.has(actorRole);
  const canAttest = AUDITOR_ROLES.has(actorRole);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return responses.filter((response) => {
      if (statusFilter !== 'all' && response.readinessStatus !== statusFilter) return false;
      const obligation = obligationById.get(response.obligationId);
      if (modalityFilter !== 'all' && obligation?.modality !== modalityFilter) return false;
      if (!term) return true;
      const policy = policyById.get(response.policyId);
      const haystack = [
        policy?.title ?? '',
        obligation?.actor ?? '',
        obligation?.action ?? '',
        obligation?.source.quote ?? '',
        response.ownerName ?? '',
        response.controlNotes,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [responses, statusFilter, modalityFilter, search, obligationById, policyById]);

  function openEditor(response: ObligationResponseRecord) {
    setEditingId(response.id);
    setDraftStatus(response.readinessStatus);
    setDraftOwner(response.ownerName ?? '');
    setDraftDueDate(response.dueDate ?? '');
    setDraftNotes(response.controlNotes);
    setDraftEvidence(
      response.evidenceLinks.map((link) => `${link.label} | ${link.url}`).join('\n'),
    );
    setDraftAttestationNote('');
    setFeedback(null);
  }

  async function handleSave(responseId: string) {
    setSavingId(responseId);
    setFeedback(null);
    try {
      const evidenceLinks = draftEvidence
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [left, right] = line.split('|').map((part) => part.trim());
          if (right) return { label: left, url: right };
          return { label: left, url: left };
        });

      const res = await fetch(
        `/api/workspaces/assessments/${assessmentId}/responses/${responseId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            readinessStatus: draftStatus,
            ownerName: draftOwner || null,
            dueDate: draftDueDate || null,
            controlNotes: draftNotes,
            evidenceLinks,
            attestationNote: draftAttestationNote || null,
          }),
        },
      );
      const payload = (await res.json()) as {
        updated?: ObligationResponseRecord;
        error?: string;
      };
      if (!res.ok || !payload.updated) {
        throw new Error(payload.error ?? 'Failed to save obligation response.');
      }
      setResponses((prev) =>
        prev.map((item) => (item.id === responseId ? payload.updated! : item)),
      );
      setEditingId(null);
      setFeedback('Saved control update and recorded attestation event.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to save update.');
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div style={{ marginTop: '1.5rem' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <label className="audit-label">
          <span>Search obligations</span>
          <input
            className="audit-input"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Instrument, actor, quote, owner..."
          />
        </label>
        <label className="audit-label">
          <span>Readiness status</span>
          <select
            className="audit-select"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">All statuses ({responses.length})</option>
            {READINESS_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <label className="audit-label">
          <span>Modality</span>
          <select
            className="audit-select"
            value={modalityFilter}
            onChange={(event) => setModalityFilter(event.target.value)}
          >
            <option value="all">All modalities</option>
            <option value="must">must</option>
            <option value="must_not">must_not</option>
            <option value="prohibited">prohibited</option>
            <option value="should">should</option>
            <option value="may">may</option>
          </select>
        </label>
      </div>

      {feedback ? (
        <div className="audit-banner" role="status">
          {feedback}
        </div>
      ) : null}

      <p style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
        Showing {filtered.length} of {responses.length} obligations. Statuses record internal
        readiness and human attestations only, not legal determinations.
      </p>

      <div className="audit-table-wrap" tabIndex={0} aria-label="Obligation register">
        <table className="audit-table">
          <thead>
            <tr>
              <th>Instrument &amp; Obligation</th>
              <th>Source Provenance</th>
              <th>Readiness Status</th>
              <th>Owner &amp; Evidence</th>
              {canEdit ? <th>Action</th> : null}
            </tr>
          </thead>
          <tbody>
            {filtered.map((response) => {
              const policy = policyById.get(response.policyId);
              const obligation = obligationById.get(response.obligationId);
              const isEditing = editingId === response.id;
              return (
                <tr key={response.id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{policy?.title ?? response.policyId}</div>
                    {obligation ? (
                      <>
                        <div style={{ marginTop: '0.25rem' }}>
                          <code>{obligation.modality}</code> · <strong>{obligation.actor}</strong>:{' '}
                          {obligation.action}
                        </div>
                        <blockquote
                          style={{
                            margin: '0.4rem 0 0',
                            paddingLeft: '0.6rem',
                            borderLeft: '2px solid var(--rule)',
                            fontSize: '0.8rem',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          &ldquo;{obligation.source.quote}&rdquo; ({obligation.source.locator})
                        </blockquote>
                      </>
                    ) : null}
                  </td>
                  <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                    {obligation ? (
                      <a href={obligation.source.url} rel="noopener noreferrer" target="_blank">
                        Primary source ↗
                      </a>
                    ) : null}
                    <div>
                      <code>{response.pinnedSourceContentHash.slice(0, 12)}…</code>
                    </div>
                  </td>
                  <td>
                    <span
                      className={`audit-badge ${
                        response.readinessStatus === 'drift_review_required'
                          ? 'audit-badge-drift'
                          : response.readinessStatus === 'evidence_recorded'
                            ? 'audit-badge-ok'
                            : ''
                      }`}
                    >
                      {STATUS_LABELS[response.readinessStatus]}
                    </span>
                    {response.attestedAt ? (
                      <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', marginTop: '0.25rem' }}>
                        Attested {response.attestedAt.slice(0, 10)}
                      </div>
                    ) : null}
                  </td>
                  <td style={{ fontSize: '0.82rem' }}>
                    {response.ownerName ? <div><strong>{response.ownerName}</strong></div> : null}
                    {response.dueDate ? <div>Due {response.dueDate}</div> : null}
                    {response.controlNotes ? <div>{response.controlNotes}</div> : null}
                    {response.evidenceLinks.length > 0 ? (
                      <ul style={{ margin: '0.25rem 0 0', paddingLeft: '1rem' }}>
                        {response.evidenceLinks.map((link) => (
                          <li key={link.url}>
                            <a href={link.url} rel="noopener noreferrer" target="_blank">
                              {link.label} ↗
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </td>
                  {canEdit ? (
                    <td>
                      {isEditing ? (
                        <div style={{ display: 'grid', gap: '0.5rem', minWidth: '240px' }}>
                          <label className="audit-label">
                            <span>Status</span>
                            <select
                              className="audit-select"
                              value={draftStatus}
                              onChange={(event) =>
                                setDraftStatus(event.target.value as ReadinessStatus)
                              }
                            >
                              {READINESS_STATUSES.map((status) => {
                                const auditorLocked =
                                  !canAttest &&
                                  (status === 'evidence_recorded' ||
                                    status === 'not_applicable_documented');
                                return (
                                  <option key={status} value={status} disabled={auditorLocked}>
                                    {STATUS_LABELS[status]}
                                    {auditorLocked ? ' (auditor only)' : ''}
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                          <label className="audit-label">
                            <span>Owner</span>
                            <input
                              className="audit-input"
                              type="text"
                              value={draftOwner}
                              onChange={(event) => setDraftOwner(event.target.value)}
                              placeholder="e.g. Privacy Officer"
                            />
                          </label>
                          <label className="audit-label">
                            <span>Due date</span>
                            <input
                              className="audit-input"
                              type="date"
                              value={draftDueDate}
                              onChange={(event) => setDraftDueDate(event.target.value)}
                            />
                          </label>
                          <label className="audit-label">
                            <span>Control notes</span>
                            <textarea
                              className="audit-textarea"
                              value={draftNotes}
                              onChange={(event) => setDraftNotes(event.target.value)}
                            />
                          </label>
                          <label className="audit-label">
                            <span>Evidence links (one per line: Label | https://...)</span>
                            <textarea
                              className="audit-textarea"
                              value={draftEvidence}
                              onChange={(event) => setDraftEvidence(event.target.value)}
                              placeholder="AI Policy PDF | https://intranet.example.com/ai-policy"
                            />
                          </label>
                          <label className="audit-label">
                            <span>Attestation log note (optional)</span>
                            <input
                              className="audit-input"
                              type="text"
                              value={draftAttestationNote}
                              onChange={(event) => setDraftAttestationNote(event.target.value)}
                              placeholder="Reviewed against current practice note"
                            />
                          </label>
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button
                              type="button"
                              className="audit-btn"
                              disabled={savingId === response.id}
                              onClick={() => handleSave(response.id)}
                            >
                              {savingId === response.id ? 'Saving…' : 'Save'}
                            </button>
                            <button
                              type="button"
                              className="audit-btn audit-btn-secondary"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="audit-btn audit-btn-secondary"
                          onClick={() => openEditor(response)}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
