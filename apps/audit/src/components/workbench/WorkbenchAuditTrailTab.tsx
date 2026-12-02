'use client';

import { useMemo, useState } from 'react';
import { IconSearch } from '@/components/icons';
import type { AuditCatalogPolicy } from '@/lib/catalog';
import { getReadinessStatusLabel } from '@/lib/taxonomy';
import type { AttestationEventRecord, DriftEventRecord } from '@/lib/workspace';

type TrailFilterKind = 'all' | 'attestation' | 'drift';

type TrailEntry =
  | {
      kind: 'attestation';
      id: string;
      timestamp: string;
      policyId: string;
      obligationId: string;
      actor: string;
      summary: string;
      hash: string;
      note: string;
    }
  | {
      kind: 'drift';
      id: string;
      timestamp: string;
      policyId: string;
      obligationId: string;
      actor: string;
      summary: string;
      hash: string;
      note: string;
      acknowledged: boolean;
    };

export interface WorkbenchAuditTrailTabProps {
  attestations: readonly AttestationEventRecord[];
  driftEvents: readonly DriftEventRecord[];
  policiesById: ReadonlyMap<string, AuditCatalogPolicy>;
}

export function WorkbenchAuditTrailTab({
  attestations,
  driftEvents,
  policiesById,
}: WorkbenchAuditTrailTabProps) {
  const [trailKindFilter, setTrailKindFilter] = useState<TrailFilterKind>('all');
  const [trailSearch, setTrailSearch] = useState('');

  const combinedTrail = useMemo(() => {
    const list: TrailEntry[] = [];
    for (const ev of attestations) {
      list.push({
        kind: 'attestation',
        id: `att-${ev.id}`,
        timestamp: ev.createdAt,
        policyId: ev.policyId,
        obligationId: ev.obligationId,
        actor: ev.actorEmail ?? 'system',
        summary: `${ev.previousStatus ? getReadinessStatusLabel(ev.previousStatus) : 'Initial'} → ${getReadinessStatusLabel(ev.newStatus)}`,
        hash: ev.sourceContentHash,
        note: ev.note ?? '',
      });
    }
    for (const ev of driftEvents) {
      list.push({
        kind: 'drift',
        id: `drift-${ev.id}`,
        timestamp: ev.acknowledgedAt ?? ev.detectedAt,
        policyId: ev.policyId,
        obligationId: `${ev.affectedObligationCount} obligation(s)`,
        actor: ev.acknowledgedByEmail ?? 'drift-sync',
        summary: ev.acknowledgedAt
          ? `Drift acknowledged (${ev.previousSourceHash.slice(0, 8)} → ${ev.newSourceHash.slice(0, 8)})`
          : `Drift detected (${ev.previousSourceHash.slice(0, 8)} → ${ev.newSourceHash.slice(0, 8)})`,
        hash: ev.newSourceHash,
        note: ev.acknowledgedAt
          ? `Acknowledged ${ev.acknowledgedAt.slice(0, 10)}`
          : 'Awaiting auditor review',
        acknowledged: Boolean(ev.acknowledgedAt),
      });
    }
    list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    const term = trailSearch.trim().toLowerCase();
    return list.filter((entry) => {
      if (trailKindFilter !== 'all' && entry.kind !== trailKindFilter) return false;
      if (!term) return true;
      const policyTitle = policiesById.get(entry.policyId)?.title ?? '';
      return [
        entry.actor,
        entry.policyId,
        policyTitle,
        entry.obligationId,
        entry.summary,
        entry.note,
        entry.hash,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [attestations, driftEvents, policiesById, trailKindFilter, trailSearch]);

  return (
    <div className="wb-overview-stack">
      <div className="trail-controls">
        <div className="wb-search-wrap" style={{ flex: '1 1 16rem' }}>
          <IconSearch size={15} className="wb-search-icon" />
          <input
            type="search"
            className="input wb-search-input"
            value={trailSearch}
            onChange={(event) => setTrailSearch(event.target.value)}
            placeholder="Filter trail by actor, policy, obligation, note, or SHA-256…"
            aria-label="Filter audit trail"
          />
        </div>
        <div className="gap-quick-pills" role="group" aria-label="Filter trail event types">
          {(
            [
              ['all', 'All events'],
              ['attestation', 'Attestations'],
              ['drift', 'Drift events'],
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              className="readiness-pill"
              aria-pressed={trailKindFilter === kind}
              onClick={() => setTrailKindFilter(kind)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {combinedTrail.length === 0 ? (
        <div className="ws-empty-state">
          No attestation or drift events match the current filter.
        </div>
      ) : (
        <div className="trail-list">
          {combinedTrail.map((entry) => {
            const policy = policiesById.get(entry.policyId);
            return (
              <article key={entry.id} className="trail-item">
                <div className="wb-cell-stack">
                  <span
                    className={`trail-kind-badge ${entry.kind === 'drift' ? 'trail-kind-badge--drift' : ''}`}
                  >
                    {entry.kind === 'drift' ? 'Source drift' : 'Attestation'}
                  </span>
                  <span className="wb-cell-sub tabular">
                    {entry.timestamp.slice(0, 19).replace('T', ' ')}Z
                  </span>
                  <span className="wb-cell-sub">{entry.actor}</span>
                </div>

                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 'var(--type-meta)' }}>
                    {policy?.title ?? entry.policyId}
                  </div>
                  <div className="wb-cell-sub" style={{ marginTop: '0.15rem' }}>
                    <code>{entry.obligationId}</code> · <strong>{entry.summary}</strong>
                  </div>
                  {entry.note ? (
                    <p style={{ fontSize: 'var(--type-small)', marginTop: '0.25rem' }}>
                      {entry.note}
                    </p>
                  ) : null}
                </div>

                <code className="wb-hash-code" title={entry.hash}>
                  {entry.hash.slice(0, 12)}…
                </code>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
