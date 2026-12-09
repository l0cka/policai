'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertOctagon,
  IconClock,
  IconExternalLink,
  IconSearch,
  IconX,
} from '@/components/icons';
import { isDueWithinDays, type TrackerRow } from '@/lib/analytics';
import {
  getJurisdictionColorVar,
  getJurisdictionLabel,
  getJurisdictionOrder,
  getLegalForceLabel,
  getLegalForceOrder,
  getModalityLabel,
  getPriorityLabel,
  getPriorityOrder,
  getReadinessStatusLabel,
  getThemeLabel,
  JURISDICTIONS,
  LEGAL_FORCES,
  MODALITIES,
  PRIORITIES,
  THEMES,
  type RemediationPriority,
} from '@/lib/taxonomy';
import type { ReadinessStatus } from '@/lib/workspace';
import { StatusPill } from './StatusPill';

export type DueWindowFilter = 'all' | 'overdue' | 'due_30d' | 'no_due_date';
export type SortMode = 'default' | 'due_asc' | 'priority' | 'legal_force' | 'updated_desc';

export interface TrackerFilterState {
  search: string;
  status: string;
  jurisdiction: string;
  legalForce: string;
  modality: string;
  theme: string;
  priority: string;
  owner: string;
  dueWindow: DueWindowFilter;
  sortMode: SortMode;
}

export interface BulkAssignmentPatch {
  ownerName?: string | null;
  dueDate?: string | null;
  priority?: RemediationPriority;
  controlRef?: string | null;
}

export interface WorkbenchTrackerTabProps {
  assessmentId: string;
  mode: 'workspace' | 'demo';
  canEdit: boolean;
  todayDate: string;
  trackerRows: readonly TrackerRow[];
  filters: TrackerFilterState;
  onUpdateFilters: (patch: Partial<TrackerFilterState>) => void;
  onResetFilters: () => void;
  onOpenRow: (row: TrackerRow, triggerEl?: HTMLElement | null) => void;
  onBulkApply: (
    responseIds: string[],
    patch: BulkAssignmentPatch,
  ) => Promise<{ updatedCount: number }>;
}

const STATUS_FILTER_OPTIONS: readonly ReadinessStatus[] = [
  'evidence_recorded',
  'gap_identified',
  'drift_review_required',
  'not_applicable_documented',
  'not_assessed',
];

export function WorkbenchTrackerTab({
  assessmentId,
  mode,
  canEdit,
  todayDate,
  trackerRows,
  filters,
  onUpdateFilters,
  onResetFilters,
  onOpenRow,
  onBulkApply,
}: WorkbenchTrackerTabProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkOwner, setBulkOwner] = useState('');
  const [bulkDueDate, setBulkDueDate] = useState('');
  const [bulkPriority, setBulkPriority] = useState<'' | RemediationPriority>('');
  const [bulkControlRef, setBulkControlRef] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [assessmentId]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (searchInputRef.current) {
        event.preventDefault();
        searchInputRef.current.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const distinctOwners = useMemo(() => {
    const set = new Set<string>();
    for (const row of trackerRows) {
      if (row.ownerName && row.ownerName.trim()) {
        set.add(row.ownerName.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [trackerRows]);

  const availableThemes = useMemo(() => {
    const present = new Set<string>();
    for (const row of trackerRows) {
      for (const theme of row.themes) present.add(theme);
    }
    return THEMES.filter((item) => present.has(item.key));
  }, [trackerRows]);

  const filteredTrackerRows = useMemo(() => {
    const term = filters.search.trim().toLowerCase();
    const matched = trackerRows.filter((row) => {
      if (filters.status !== 'all' && row.readinessStatus !== filters.status) return false;
      if (filters.jurisdiction !== 'all' && row.jurisdiction !== filters.jurisdiction) return false;
      if (filters.legalForce !== 'all' && row.legalForce !== filters.legalForce) return false;
      if (filters.modality !== 'all') {
        if (filters.modality === 'instrument_level') {
          if (!row.isInstrumentLevel) return false;
        } else if (row.modality !== filters.modality) {
          return false;
        }
      }
      if (filters.theme !== 'all' && !row.themes.includes(filters.theme)) return false;
      if (filters.priority !== 'all' && row.priority !== filters.priority) return false;
      if (filters.owner !== 'all') {
        if (filters.owner === '__unassigned__') {
          if (row.ownerName && row.ownerName.trim()) return false;
        } else if ((row.ownerName ?? '').trim() !== filters.owner) {
          return false;
        }
      }
      if (filters.dueWindow === 'overdue') {
        if (!row.isOverdue) return false;
      } else if (filters.dueWindow === 'due_30d') {
        if (!isDueWithinDays(row.dueDate, 30, todayDate)) return false;
      } else if (filters.dueWindow === 'no_due_date') {
        if (row.dueDate !== null) return false;
      }
      if (!term) return true;
      const haystack = [
        row.policy.title,
        row.policyId,
        row.obligationId,
        row.actor,
        row.action,
        row.quote,
        row.locator,
        row.controlRef ?? '',
        row.ownerName ?? '',
        row.controlNotes,
        row.remediationPlan,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });

    const sorted = [...matched];
    switch (filters.sortMode) {
      case 'due_asc':
        sorted.sort((a, b) => {
          if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
            return a.dueDate.localeCompare(b.dueDate);
          }
          if (a.dueDate && !b.dueDate) return -1;
          if (!a.dueDate && b.dueDate) return 1;
          return a.policy.title.localeCompare(b.policy.title);
        });
        break;
      case 'priority':
        sorted.sort((a, b) => {
          const diff = getPriorityOrder(a.priority) - getPriorityOrder(b.priority);
          if (diff !== 0) return diff;
          return a.policy.title.localeCompare(b.policy.title);
        });
        break;
      case 'legal_force':
        sorted.sort((a, b) => {
          const diff = getLegalForceOrder(a.legalForce) - getLegalForceOrder(b.legalForce);
          if (diff !== 0) return diff;
          return a.policy.title.localeCompare(b.policy.title);
        });
        break;
      case 'updated_desc':
        sorted.sort((a, b) => {
          const aTime = a.response?.updatedAt ?? '';
          const bTime = b.response?.updatedAt ?? '';
          return bTime.localeCompare(aTime);
        });
        break;
      default:
        sorted.sort((a, b) => {
          const jurDiff = getJurisdictionOrder(a.jurisdiction) - getJurisdictionOrder(b.jurisdiction);
          if (jurDiff !== 0) return jurDiff;
          const titleDiff = a.policy.title.localeCompare(b.policy.title);
          if (titleDiff !== 0) return titleDiff;
          return a.obligationId.localeCompare(b.obligationId);
        });
        break;
    }

    return sorted;
  }, [filters, todayDate, trackerRows]);

  const activeFilterChips = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (filters.search.trim()) {
      chips.push({
        key: 'search',
        label: `Search: "${filters.search.trim()}"`,
        clear: () => onUpdateFilters({ search: '' }),
      });
    }
    if (filters.status !== 'all') {
      chips.push({
        key: 'status',
        label: `Status: ${getReadinessStatusLabel(filters.status)}`,
        clear: () => onUpdateFilters({ status: 'all' }),
      });
    }
    if (filters.jurisdiction !== 'all') {
      chips.push({
        key: 'jurisdiction',
        label: `Jurisdiction: ${getJurisdictionLabel(filters.jurisdiction)}`,
        clear: () => onUpdateFilters({ jurisdiction: 'all' }),
      });
    }
    if (filters.legalForce !== 'all') {
      chips.push({
        key: 'legalForce',
        label: `Force: ${getLegalForceLabel(filters.legalForce)}`,
        clear: () => onUpdateFilters({ legalForce: 'all' }),
      });
    }
    if (filters.modality !== 'all') {
      chips.push({
        key: 'modality',
        label: `Modality: ${filters.modality === 'instrument_level' ? 'Instrument-level' : getModalityLabel(filters.modality)}`,
        clear: () => onUpdateFilters({ modality: 'all' }),
      });
    }
    if (filters.theme !== 'all') {
      chips.push({
        key: 'theme',
        label: `Theme: ${getThemeLabel(filters.theme)}`,
        clear: () => onUpdateFilters({ theme: 'all' }),
      });
    }
    if (filters.priority !== 'all') {
      chips.push({
        key: 'priority',
        label: `Priority: ${getPriorityLabel(filters.priority)}`,
        clear: () => onUpdateFilters({ priority: 'all' }),
      });
    }
    if (filters.owner !== 'all') {
      chips.push({
        key: 'owner',
        label: `Owner: ${filters.owner === '__unassigned__' ? 'Unassigned' : filters.owner}`,
        clear: () => onUpdateFilters({ owner: 'all' }),
      });
    }
    if (filters.dueWindow !== 'all') {
      const map: Record<Exclude<DueWindowFilter, 'all'>, string> = {
        overdue: 'Overdue',
        due_30d: 'Due within 30 days',
        no_due_date: 'No due date',
      };
      chips.push({
        key: 'dueWindow',
        label: `Due: ${map[filters.dueWindow]}`,
        clear: () => onUpdateFilters({ dueWindow: 'all' }),
      });
    }
    return chips;
  }, [filters, onUpdateFilters]);

  const visibleSelectableIds = useMemo(
    () =>
      filteredTrackerRows
        .map((row) => row.response?.id)
        .filter((id): id is string => Boolean(id)),
    [filteredTrackerRows],
  );

  const allVisibleSelected =
    visibleSelectableIds.length > 0 &&
    visibleSelectableIds.every((id) => selectedIds.has(id));

  function toggleSelectAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of visibleSelectableIds) next.delete(id);
      } else {
        for (const id of visibleSelectableIds) next.add(id);
      }
      return next;
    });
  }

  function toggleSelectRow(responseId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(responseId)) {
        next.delete(responseId);
      } else {
        next.add(responseId);
      }
      return next;
    });
  }

  async function handleApply() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    const patch: BulkAssignmentPatch = {};
    if (bulkOwner.trim()) patch.ownerName = bulkOwner.trim();
    if (bulkDueDate) patch.dueDate = bulkDueDate;
    if (bulkPriority) patch.priority = bulkPriority;
    if (bulkControlRef.trim()) patch.controlRef = bulkControlRef.trim();

    if (Object.keys(patch).length === 0) {
      setBulkFeedback({
        kind: 'error',
        text: 'Enter at least one field (owner, due date, priority, or control ref) to apply.',
      });
      return;
    }

    setBulkBusy(true);
    setBulkFeedback(null);
    try {
      const result = await onBulkApply(ids, patch);
      setSelectedIds(new Set());
      setBulkOwner('');
      setBulkDueDate('');
      setBulkPriority('');
      setBulkControlRef('');
      setBulkFeedback({
        kind: 'ok',
        text:
          mode === 'demo'
            ? `Updated ${result.updatedCount} selected obligation(s) in your sample session.`
            : `Updated ${result.updatedCount} obligation(s).`,
      });
    } catch (error) {
      setBulkFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Unable to apply bulk update.',
      });
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="wb-overview-stack">
      <section className="wb-filter-bar" aria-label="Filter obligations">
        <div className="wb-filter-primary">
          <div className="wb-search-wrap">
            <IconSearch size={15} className="wb-search-icon" />
            <input
              ref={searchInputRef}
              type="search"
              className="input wb-search-input"
              value={filters.search}
              onChange={(event) => onUpdateFilters({ search: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  if (filters.search !== '') {
                    onUpdateFilters({ search: '' });
                  } else {
                    event.currentTarget.blur();
                  }
                }
              }}
              placeholder="Search title, actor, quote, locator, control ref, owner…"
              aria-label="Search obligations"
            />
            {filters.search !== '' ? (
              <button
                type="button"
                className="wb-search-clear"
                aria-label="Clear obligation search"
                onClick={() => {
                  onUpdateFilters({ search: '' });
                  searchInputRef.current?.focus();
                }}
              >
                <IconX size={14} />
              </button>
            ) : (
              <span className="wb-search-kbd" aria-hidden="true">
                /
              </span>
            )}
          </div>

          <select
            className="wb-filter-select"
            value={filters.status}
            onChange={(event) => onUpdateFilters({ status: event.target.value })}
            aria-label="Filter by readiness status"
          >
            <option value="all">All statuses</option>
            {STATUS_FILTER_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {getReadinessStatusLabel(status)}
              </option>
            ))}
          </select>

          <select
            className="wb-filter-select"
            value={filters.jurisdiction}
            onChange={(event) => onUpdateFilters({ jurisdiction: event.target.value })}
            aria-label="Filter by jurisdiction"
          >
            <option value="all">All jurisdictions</option>
            {JURISDICTIONS.map((jur) => (
              <option key={jur.key} value={jur.key}>
                {jur.label}
              </option>
            ))}
          </select>

          <select
            className="wb-filter-select"
            value={filters.legalForce}
            onChange={(event) => onUpdateFilters({ legalForce: event.target.value })}
            aria-label="Filter by legal force"
          >
            <option value="all">All legal forces</option>
            {LEGAL_FORCES.map((lf) => (
              <option key={lf.key} value={lf.key}>
                {lf.label}
              </option>
            ))}
          </select>

          <select
            className="wb-filter-select"
            value={filters.sortMode}
            onChange={(event) => onUpdateFilters({ sortMode: event.target.value as SortMode })}
            aria-label="Sort obligations"
          >
            <option value="default">Sort: Jurisdiction &amp; instrument</option>
            <option value="due_asc">Sort: Nearest due date</option>
            <option value="priority">Sort: Highest priority</option>
            <option value="legal_force">Sort: Strongest legal force</option>
            <option value="updated_desc">Sort: Recently updated</option>
          </select>
        </div>

        <div className="wb-filter-secondary">
          <select
            className="wb-filter-select"
            value={filters.modality}
            onChange={(event) => onUpdateFilters({ modality: event.target.value })}
            aria-label="Filter by modality"
          >
            <option value="all">All modalities</option>
            {MODALITIES.map((mod) => (
              <option key={mod.key} value={mod.key}>
                {mod.label}
              </option>
            ))}
            <option value="instrument_level">Instrument-level</option>
          </select>

          <select
            className="wb-filter-select"
            value={filters.theme}
            onChange={(event) => onUpdateFilters({ theme: event.target.value })}
            aria-label="Filter by theme"
          >
            <option value="all">All themes</option>
            {availableThemes.map((theme) => (
              <option key={theme.key} value={theme.key}>
                {theme.label}
              </option>
            ))}
          </select>

          <select
            className="wb-filter-select"
            value={filters.priority}
            onChange={(event) => onUpdateFilters({ priority: event.target.value })}
            aria-label="Filter by priority"
          >
            <option value="all">All priorities</option>
            {PRIORITIES.map((prio) => (
              <option key={prio} value={prio}>
                {getPriorityLabel(prio)}
              </option>
            ))}
          </select>

          <select
            className="wb-filter-select"
            value={filters.owner}
            onChange={(event) => onUpdateFilters({ owner: event.target.value })}
            aria-label="Filter by owner"
          >
            <option value="all">All owners</option>
            <option value="__unassigned__">Unassigned</option>
            {distinctOwners.map((owner) => (
              <option key={owner} value={owner}>
                {owner}
              </option>
            ))}
          </select>

          <select
            className="wb-filter-select"
            value={filters.dueWindow}
            onChange={(event) =>
              onUpdateFilters({ dueWindow: event.target.value as DueWindowFilter })
            }
            aria-label="Filter by due window"
          >
            <option value="all">Any due date</option>
            <option value="overdue">Overdue</option>
            <option value="due_30d">Due within 30 days</option>
            <option value="no_due_date">No due date</option>
          </select>
        </div>

        <div className="wb-filter-footer">
          <div className="wb-active-chips">
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="wb-filter-chip"
                onClick={chip.clear}
              >
                <span>{chip.label}</span>
                <IconX size={12} />
              </button>
            ))}
            {activeFilterChips.length > 0 ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onResetFilters}
              >
                Reset filters
              </button>
            ) : null}
          </div>
          <p className="wb-filter-count tabular" aria-live="polite">
            Showing {filteredTrackerRows.length} of {trackerRows.length} obligations
          </p>
        </div>
      </section>

      {canEdit && selectedIds.size > 0 ? (
        <section className="wb-bulk-bar" aria-label="Bulk assignment bar">
          <div className="wb-bulk-head">
            <div>
              <span className="wb-bulk-title">
                Bulk assignment: {selectedIds.size} selected
              </span>
              <p className="wb-bulk-note">
                Assign owner, due date, priority, or control reference across selected items.
                Readiness status stays per-obligation to preserve attestation integrity.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSelectedIds(new Set())}
            >
              Clear selection
            </button>
          </div>

          <div className="wb-bulk-fields">
            <label className="field">
              <span className="label">Owner</span>
              <input
                className="input"
                type="text"
                value={bulkOwner}
                onChange={(event) => setBulkOwner(event.target.value)}
                placeholder="e.g. General Counsel"
                maxLength={120}
                disabled={bulkBusy}
              />
            </label>
            <label className="field">
              <span className="label">Due date</span>
              <input
                className="input"
                type="date"
                value={bulkDueDate}
                onChange={(event) => setBulkDueDate(event.target.value)}
                disabled={bulkBusy}
              />
            </label>
            <label className="field">
              <span className="label">Priority</span>
              <select
                className="select"
                value={bulkPriority}
                onChange={(event) =>
                  setBulkPriority(event.target.value as '' | RemediationPriority)
                }
                disabled={bulkBusy}
              >
                <option value="">Leave unchanged</option>
                {PRIORITIES.map((prio) => (
                  <option key={prio} value={prio}>
                    {getPriorityLabel(prio)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Control ref</span>
              <input
                className="input"
                type="text"
                value={bulkControlRef}
                onChange={(event) => setBulkControlRef(event.target.value)}
                placeholder="e.g. CTRL-AI-020"
                maxLength={80}
                disabled={bulkBusy}
              />
            </label>
            <button
              type="button"
              className="btn"
              onClick={handleApply}
              disabled={bulkBusy}
            >
              {bulkBusy ? 'Applying…' : `Apply to ${selectedIds.size}`}
            </button>
          </div>
        </section>
      ) : null}

      {bulkFeedback ? (
        <div
          className={
            bulkFeedback.kind === 'error'
              ? 'audit-banner audit-banner--alarm'
              : 'audit-banner'
          }
          role={bulkFeedback.kind === 'error' ? 'alert' : 'status'}
        >
          {bulkFeedback.text}
        </div>
      ) : null}

      {filteredTrackerRows.length === 0 ? (
        <div className="ws-empty-state">
          No obligations match the current filter combination. Clear filters to view the full
          register.
        </div>
      ) : (
        <div className="wb-table-wrap">
          <table className="wb-table" aria-label="Obligation workbench register">
            <thead>
              <tr>
                {canEdit ? (
                  <th className="wb-cell-check">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible obligations"
                    />
                  </th>
                ) : null}
                <th className="wb-col-status">Readiness status</th>
                <th className="wb-col-obligation">Instrument and obligation</th>
                <th className="wb-col-ref">Control Ref</th>
                <th className="wb-col-owner">Owner</th>
                <th className="wb-col-priority">Priority</th>
                <th className="wb-col-due">Due</th>
                <th className="wb-col-source">Source SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {filteredTrackerRows.map((row) => {
                const railColor = getJurisdictionColorVar(row.jurisdiction);
                const responseId = row.response?.id ?? null;
                const isSelected = responseId !== null && selectedIds.has(responseId);
                const bindingModality =
                  row.modality === 'must' ||
                  row.modality === 'must_not' ||
                  row.modality === 'prohibited';
                const activeDrift = Boolean(
                  row.activeDriftEvent && !row.activeDriftEvent.acknowledgedAt,
                );

                return (
                  <tr key={row.key} className={isSelected ? 'wb-row--selected' : ''}>
                    {canEdit ? (
                      <td className="wb-cell-check">
                        {responseId ? (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectRow(responseId)}
                            aria-label={`Select ${row.policy.title}`}
                          />
                        ) : null}
                      </td>
                    ) : null}

                    <td className="wb-col-status">
                      <span className="wb-mobile-label">Readiness status</span>
                      <StatusPill status={row.readinessStatus} compact />
                    </td>

                    <td className="wb-col-obligation">
                      <button
                        type="button"
                        className="wb-row-trigger"
                        onClick={(event) => onOpenRow(row, event.currentTarget)}
                      >
                        <span className="wb-instrument-eyebrow">
                          <span
                            className="jd-dot"
                            style={{ background: railColor }}
                            aria-hidden="true"
                          />
                          <span>{getJurisdictionLabel(row.jurisdiction)}</span>
                          <span>{getLegalForceLabel(row.legalForce)}</span>
                        </span>
                        <span className="wb-instrument-title">{row.policy.title}</span>
                        <span className="wb-obligation-line">
                          <span
                            className={`modality-tag ${bindingModality ? 'modality-tag--binding' : ''}`}
                          >
                            {row.isInstrumentLevel
                              ? 'Instrument'
                              : getModalityLabel(row.modality)}
                          </span>
                          <span className="wb-obligation-actor">{row.actor}:</span>
                          <span>{row.action}</span>
                        </span>
                      </button>
                    </td>

                    <td className="wb-col-ref">
                      <span className="wb-mobile-label">Control Ref</span>
                      {row.controlRef ? (
                        <span className="control-ref-badge">{row.controlRef}</span>
                      ) : (
                        <span className="wb-cell-sub">No control ref</span>
                      )}
                    </td>

                    <td className="wb-col-owner">
                      <span className="wb-mobile-label">Owner</span>
                      <span className={row.ownerName ? 'wb-owner' : 'wb-owner wb-owner--none'}>
                        {row.ownerName || 'Unassigned'}
                      </span>
                    </td>

                    <td className="wb-col-priority">
                      <span className="wb-mobile-label">Priority</span>
                      <span className={`priority-tag priority-tag--${row.priority}`}>
                        {getPriorityLabel(row.priority)}
                      </span>
                    </td>

                    <td className="wb-col-due">
                      <span className="wb-mobile-label">Due</span>
                      {row.isOverdue ? (
                        <span className="overdue-flag tabular">
                          <IconClock size={12} />
                          <span>Overdue {row.dueDate}</span>
                        </span>
                      ) : row.dueDate ? (
                        <span className="tabular">Due {row.dueDate}</span>
                      ) : (
                        <span className="wb-cell-sub">No due date</span>
                      )}
                    </td>

                    <td className="wb-col-source">
                      <span className="wb-mobile-label">Source SHA-256</span>
                      <span className="wb-source-cell">
                        <code className="wb-hash-code" title={row.sourceContentHash}>
                          {row.sourceContentHash.slice(0, 8)}…
                        </code>
                        <a
                          href={row.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="wb-source-inline-link"
                        >
                          <span>Source</span>
                          <IconExternalLink size={12} />
                        </a>
                        {activeDrift ? (
                          <span className="overdue-flag">
                            <IconAlertOctagon size={12} />
                            <span>Drift</span>
                          </span>
                        ) : null}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
