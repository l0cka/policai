'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertOctagon,
  IconArrowLeft,
  IconClock,
  IconDownload,
  IconExternalLink,
  IconLock,
  IconPrinter,
  IconRefreshCw,
  IconSearch,
  IconX,
} from '@/components/icons';
import { PageIntro } from '@/components/layout/PageIntro';
import { AustraliaReadinessMap } from '@/components/viz/AustraliaReadinessMap';
import { FacetBreakdownChart } from '@/components/viz/BreakdownCharts';
import {
  ReadinessDistributionBar,
  ReadinessKpiRail,
  type ReadinessStatusKey,
} from '@/components/viz/ReadinessBar';
import {
  buildTrackerRows,
  computeDashboardMetrics,
  isDueWithinDays,
  type TrackerRow,
} from '@/lib/analytics';
import type { OrgRole } from '@/lib/auth';
import {
  buildAuditPackDocument,
  renderAuditPackCsv,
  renderAuditPackHtml,
  renderAuditPackJson,
  renderAuditPackMarkdown,
  type ExportResponseOverlay,
  type ExportView,
} from '@/lib/export-pack';
import {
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
import type {
  AssessmentDetail,
  AttestationEventRecord,
  DriftEventRecord,
  ObligationResponseRecord,
  ReadinessStatus,
} from '@/lib/workspace';
import { DriftPanel, type DriftAcknowledgePayload } from './DriftPanel';
import { GapRegister } from './GapRegister';
import { ObligationDrawer, type ObligationSavePayload } from './ObligationDrawer';
import { StatusPill } from './StatusPill';
import './workbench.css';

export type WorkbenchTab = 'overview' | 'tracker' | 'gaps' | 'audit';

export interface AssessmentWorkbenchProps {
  mode: 'workspace' | 'demo';
  orgName: string;
  actorRole: OrgRole;
  actorEmail: string;
  detail: AssessmentDetail;
  initialTab?: WorkbenchTab;
  onResetDemo?: () => void;
}

type DueWindowFilter = 'all' | 'overdue' | 'due_30d' | 'no_due_date';
type SortMode = 'default' | 'due_asc' | 'priority' | 'legal_force' | 'updated_desc';
type TrailFilterKind = 'all' | 'attestation' | 'drift';

const VALID_TABS = new Set<WorkbenchTab>(['overview', 'tracker', 'gaps', 'audit']);

const STATUS_FILTER_OPTIONS: readonly ReadinessStatus[] = [
  'evidence_recorded',
  'gap_identified',
  'drift_review_required',
  'not_applicable_documented',
  'not_assessed',
];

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

function isContributorRole(role: OrgRole): boolean {
  return role === 'owner' || role === 'auditor' || role === 'contributor';
}

function triggerClientBlobDownload(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openClientHtmlPreview(html: string, filename: string) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const opened = window.open(url, '_blank', 'noopener');
  if (!opened) {
    triggerClientBlobDownload(html, 'text/html;charset=utf-8', filename);
    return;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function AssessmentWorkbench({
  mode,
  orgName,
  actorRole,
  actorEmail,
  detail,
  initialTab = 'overview',
  onResetDemo,
}: AssessmentWorkbenchProps) {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>(
    VALID_TABS.has(initialTab) ? initialTab : 'overview',
  );
  const [responses, setResponses] = useState<ObligationResponseRecord[]>(detail.responses);
  const [attestations, setAttestations] = useState<AttestationEventRecord[]>(detail.attestations);
  const [driftEvents, setDriftEvents] = useState<DriftEventRecord[]>(detail.driftEvents);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [jurisdictionFilter, setJurisdictionFilter] = useState<string>('all');
  const [legalForceFilter, setLegalForceFilter] = useState<string>('all');
  const [modalityFilter, setModalityFilter] = useState<string>('all');
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');
  const [dueWindowFilter, setDueWindowFilter] = useState<DueWindowFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('default');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkOwner, setBulkOwner] = useState('');
  const [bulkDueDate, setBulkDueDate] = useState('');
  const [bulkPriority, setBulkPriority] = useState<'' | RemediationPriority>('');
  const [bulkControlRef, setBulkControlRef] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );

  const [drawerRowKey, setDrawerRowKey] = useState<string | null>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [trailKindFilter, setTrailKindFilter] = useState<TrailFilterKind>('all');
  const [trailSearch, setTrailSearch] = useState('');

  const todayDate = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const assessmentId = detail.assessment.id;
  const archived = detail.assessment.status === 'archived';
  const canEdit = !archived && isContributorRole(actorRole);
  const canReactivate = archived && mode === 'workspace' && (actorRole === 'auditor' || actorRole === 'owner');
  const [reactivating, setReactivating] = useState(false);
  const [reactivateError, setReactivateError] = useState<string | null>(null);

  async function reactivateAssessment() {
    setReactivating(true);
    setReactivateError(null);
    try {
      const res = await fetch(`/api/workspaces/assessments/${encodeURIComponent(assessmentId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'active' }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? 'Unable to reactivate this assessment.');
      }
      window.location.reload();
    } catch (error) {
      setReactivateError(error instanceof Error ? error.message : 'Unable to reactivate this assessment.');
      setReactivating(false);
    }
  }

  useEffect(() => {
    setResponses(detail.responses);
    setAttestations(detail.attestations);
    setDriftEvents(detail.driftEvents);
    setSelectedIds(new Set());
    setDrawerRowKey(null);
  }, [detail]);

  const switchTab = useCallback((tab: WorkbenchTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(null, '', url.toString());
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const param = new URLSearchParams(window.location.search).get('tab') as WorkbenchTab | null;
      if (param && VALID_TABS.has(param)) {
        setActiveTab(param);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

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
      if (activeTab === 'tracker' && searchInputRef.current) {
        event.preventDefault();
        searchInputRef.current.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab]);

  const policiesById = useMemo(
    () => new Map(detail.catalog.policies.map((policy) => [policy.id, policy])),
    [detail.catalog.policies],
  );

  const trackerRows = useMemo(
    () =>
      buildTrackerRows({
        policies: detail.catalog.policies,
        ruleScopes: detail.catalog.ruleScopes,
        obligations: detail.catalog.obligations,
        responses,
        driftEvents,
        todayDate,
      }),
    [detail.catalog.obligations, detail.catalog.policies, detail.catalog.ruleScopes, driftEvents, responses, todayDate],
  );

  const metrics = useMemo(
    () =>
      computeDashboardMetrics(trackerRows, {
        policies: detail.catalog.policies,
        driftEvents,
        todayDate,
      }),
    [detail.catalog.policies, driftEvents, todayDate, trackerRows],
  );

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
    const term = search.trim().toLowerCase();
    const matched = trackerRows.filter((row) => {
      if (statusFilter !== 'all' && row.readinessStatus !== statusFilter) return false;
      if (jurisdictionFilter !== 'all' && row.jurisdiction !== jurisdictionFilter) return false;
      if (legalForceFilter !== 'all' && row.legalForce !== legalForceFilter) return false;
      if (modalityFilter !== 'all') {
        if (modalityFilter === 'instrument_level') {
          if (!row.isInstrumentLevel) return false;
        } else if (row.modality !== modalityFilter) {
          return false;
        }
      }
      if (themeFilter !== 'all' && !row.themes.includes(themeFilter)) return false;
      if (priorityFilter !== 'all' && row.priority !== priorityFilter) return false;
      if (ownerFilter !== 'all') {
        if (ownerFilter === '__unassigned__') {
          if (row.ownerName && row.ownerName.trim()) return false;
        } else if ((row.ownerName ?? '').trim() !== ownerFilter) {
          return false;
        }
      }
      if (dueWindowFilter === 'overdue') {
        if (!row.isOverdue) return false;
      } else if (dueWindowFilter === 'due_30d') {
        if (!isDueWithinDays(row.dueDate, 30, todayDate)) return false;
      } else if (dueWindowFilter === 'no_due_date') {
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
    switch (sortMode) {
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
  }, [
    dueWindowFilter,
    jurisdictionFilter,
    legalForceFilter,
    modalityFilter,
    ownerFilter,
    priorityFilter,
    search,
    sortMode,
    statusFilter,
    themeFilter,
    todayDate,
    trackerRows,
  ]);

  const activeFilterChips = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (search.trim()) {
      chips.push({ key: 'search', label: `Search: "${search.trim()}"`, clear: () => setSearch('') });
    }
    if (statusFilter !== 'all') {
      chips.push({
        key: 'status',
        label: `Status: ${getReadinessStatusLabel(statusFilter)}`,
        clear: () => setStatusFilter('all'),
      });
    }
    if (jurisdictionFilter !== 'all') {
      chips.push({
        key: 'jurisdiction',
        label: `Jurisdiction: ${getJurisdictionLabel(jurisdictionFilter)}`,
        clear: () => setJurisdictionFilter('all'),
      });
    }
    if (legalForceFilter !== 'all') {
      chips.push({
        key: 'legalForce',
        label: `Force: ${getLegalForceLabel(legalForceFilter)}`,
        clear: () => setLegalForceFilter('all'),
      });
    }
    if (modalityFilter !== 'all') {
      chips.push({
        key: 'modality',
        label: `Modality: ${modalityFilter === 'instrument_level' ? 'Instrument-level' : getModalityLabel(modalityFilter)}`,
        clear: () => setModalityFilter('all'),
      });
    }
    if (themeFilter !== 'all') {
      chips.push({
        key: 'theme',
        label: `Theme: ${getThemeLabel(themeFilter)}`,
        clear: () => setThemeFilter('all'),
      });
    }
    if (priorityFilter !== 'all') {
      chips.push({
        key: 'priority',
        label: `Priority: ${getPriorityLabel(priorityFilter)}`,
        clear: () => setPriorityFilter('all'),
      });
    }
    if (ownerFilter !== 'all') {
      chips.push({
        key: 'owner',
        label: `Owner: ${ownerFilter === '__unassigned__' ? 'Unassigned' : ownerFilter}`,
        clear: () => setOwnerFilter('all'),
      });
    }
    if (dueWindowFilter !== 'all') {
      const map: Record<Exclude<DueWindowFilter, 'all'>, string> = {
        overdue: 'Overdue',
        due_30d: 'Due within 30 days',
        no_due_date: 'No due date',
      };
      chips.push({
        key: 'dueWindow',
        label: `Due: ${map[dueWindowFilter]}`,
        clear: () => setDueWindowFilter('all'),
      });
    }
    return chips;
  }, [
    dueWindowFilter,
    jurisdictionFilter,
    legalForceFilter,
    modalityFilter,
    ownerFilter,
    priorityFilter,
    search,
    statusFilter,
    themeFilter,
  ]);

  function resetAllFilters() {
    setSearch('');
    setStatusFilter('all');
    setJurisdictionFilter('all');
    setLegalForceFilter('all');
    setModalityFilter('all');
    setThemeFilter('all');
    setPriorityFilter('all');
    setOwnerFilter('all');
    setDueWindowFilter('all');
    setSortMode('default');
  }

  function jumpToTrackerWith(patch: {
    status?: string;
    jurisdiction?: string;
    legalForce?: string;
    theme?: string;
    search?: string;
  }) {
    if (patch.status !== undefined) setStatusFilter(patch.status);
    if (patch.jurisdiction !== undefined) setJurisdictionFilter(patch.jurisdiction);
    if (patch.legalForce !== undefined) setLegalForceFilter(patch.legalForce);
    if (patch.theme !== undefined) setThemeFilter(patch.theme);
    if (patch.search !== undefined) setSearch(patch.search);
    switchTab('tracker');
  }

  const activeDrawerRow = useMemo(
    () => (drawerRowKey ? trackerRows.find((row) => row.key === drawerRowKey) ?? null : null),
    [drawerRowKey, trackerRows],
  );

  function openDrawerForRow(row: TrackerRow, triggerEl?: HTMLElement | null) {
    drawerTriggerRef.current = triggerEl ?? null;
    setDrawerRowKey(row.key);
  }

  const closeDrawer = useCallback(() => {
    setDrawerRowKey(null);
  }, []);

  function buildDemoPackDocument() {
    const overlayByObligationId: Record<string, ExportResponseOverlay> = {};
    for (const item of responses) {
      overlayByObligationId[item.obligationId] = {
        readinessStatus: item.readinessStatus,
        ownerName: item.ownerName,
        controlNotes: item.controlNotes,
        evidenceLinks: item.evidenceLinks,
        dueDate: item.dueDate,
        attestedAt: item.attestedAt,
        attestedByEmail: item.attestedByEmail,
        controlRef: item.controlRef,
        priority: item.priority,
        remediationPlan: item.remediationPlan,
      };
    }
    return buildAuditPackDocument({
      catalog: detail.catalog,
      scope: {
        packKind: 'organisation_pack',
        audiences: detail.assessment.audiences,
        jurisdictions: detail.assessment.jurisdictions,
        policyIds: detail.assessment.selectedPolicyIds,
      },
      preparedFor: orgName,
      packTitle: detail.assessment.title,
      responsesByObligationId: overlayByObligationId,
      driftEvents,
    });
  }

  function handleDemoExport(format: 'html' | 'csv' | 'md' | 'json', view: ExportView = 'full') {
    const doc = buildDemoPackDocument();
    const slug = `${detail.assessment.id}-${view}`;
    if (format === 'html') {
      const html = renderAuditPackHtml(doc, { view, todayDate });
      openClientHtmlPreview(html, `${slug}.html`);
      return;
    }
    if (format === 'csv') {
      const csv = renderAuditPackCsv(doc, { view, todayDate });
      triggerClientBlobDownload(csv, 'text/csv;charset=utf-8', `${slug}.csv`);
      return;
    }
    if (format === 'md') {
      const md = renderAuditPackMarkdown(doc, { view, todayDate });
      triggerClientBlobDownload(md, 'text/markdown;charset=utf-8', `${slug}.md`);
      return;
    }
    const json = renderAuditPackJson(doc, { view, todayDate });
    triggerClientBlobDownload(json, 'application/json;charset=utf-8', `${slug}.json`);
  }

  async function handleSaveObligation(payload: ObligationSavePayload) {
    if (mode === 'demo') {
      const nowIso = new Date().toISOString();
      const target = responses.find((item) => item.id === payload.responseId);
      if (!target) return;
      const statusChanged = target.readinessStatus !== payload.readinessStatus;
      const isAttestation =
        payload.readinessStatus === 'evidence_recorded' ||
        payload.readinessStatus === 'not_applicable_documented';

      const updated: ObligationResponseRecord = {
        ...target,
        readinessStatus: payload.readinessStatus,
        controlRef: payload.controlRef,
        priority: payload.priority,
        ownerName: payload.ownerName,
        dueDate: payload.dueDate,
        evidenceLinks: payload.evidenceLinks,
        controlNotes: payload.controlNotes,
        remediationPlan: payload.remediationPlan,
        attestedAt: statusChanged && isAttestation ? nowIso : target.attestedAt,
        attestedByEmail: statusChanged && isAttestation ? actorEmail : target.attestedByEmail,
        updatedAt: nowIso,
      };
      setResponses((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));

      if (statusChanged || payload.attestationNote) {
        const newEvent: AttestationEventRecord = {
          id: `demo-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          responseId: updated.id,
          obligationId: updated.obligationId,
          policyId: updated.policyId,
          actorEmail,
          previousStatus: target.readinessStatus,
          newStatus: updated.readinessStatus,
          note: payload.attestationNote ?? 'Updated control record in interactive demo.',
          sourceContentHash: updated.pinnedSourceContentHash,
          createdAt: nowIso,
        };
        setAttestations((prev) => [newEvent, ...prev]);
      }
      return;
    }

    const res = await fetch(
      `/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/responses/${encodeURIComponent(payload.responseId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          readinessStatus: payload.readinessStatus,
          controlRef: payload.controlRef,
          priority: payload.priority,
          ownerName: payload.ownerName,
          dueDate: payload.dueDate,
          evidenceLinks: payload.evidenceLinks,
          controlNotes: payload.controlNotes,
          remediationPlan: payload.remediationPlan,
          attestationNote: payload.attestationNote,
        }),
      },
    );

    const body = (await res.json().catch(() => ({}))) as {
      updated?: ObligationResponseRecord;
      attestationEvent?: AttestationEventRecord | null;
      error?: string;
    };

    if (!res.ok || !body.updated) {
      throw new Error(body.error ?? 'Failed to save obligation response.');
    }

    setResponses((prev) =>
      prev.map((item) => (item.id === payload.responseId ? body.updated! : item)),
    );
    if (body.attestationEvent) {
      setAttestations((prev) => [body.attestationEvent!, ...prev]);
    }
  }

  async function handleAcknowledgeDrift(payload: DriftAcknowledgePayload) {
    const targetEvent = driftEvents.find((ev) => ev.id === payload.driftEventId);
    if (!targetEvent) return;

    if (mode === 'demo') {
      const nowIso = new Date().toISOString();
      setDriftEvents((prev) =>
        prev.map((ev) =>
          ev.id === payload.driftEventId
            ? { ...ev, acknowledgedAt: nowIso, acknowledgedByEmail: actorEmail }
            : ev,
        ),
      );
      const affected: ObligationResponseRecord[] = [];
      setResponses((prev) =>
        prev.map((item) => {
          if (item.policyId !== targetEvent.policyId) return item;
          const nextItem: ObligationResponseRecord = {
            ...item,
            readinessStatus:
              item.readinessStatus === 'drift_review_required'
                ? payload.nextStatus
                : item.readinessStatus,
            pinnedPolicyRevisionHash: targetEvent.newRevisionHash,
            pinnedSourceContentHash: targetEvent.newSourceHash,
            attestedAt: nowIso,
            attestedByEmail: actorEmail,
            updatedAt: nowIso,
          };
          affected.push(nextItem);
          return nextItem;
        }),
      );
      const newEvents: AttestationEventRecord[] = affected.map((item, idx) => ({
        id: `demo-drift-ack-${Date.now()}-${idx}`,
        responseId: item.id,
        obligationId: item.obligationId,
        policyId: item.policyId,
        actorEmail,
        previousStatus: 'drift_review_required',
        newStatus: item.readinessStatus,
        note:
          payload.note ||
          `Acknowledged SHA-256 drift (${targetEvent.previousSourceHash.slice(0, 8)} → ${targetEvent.newSourceHash.slice(0, 8)}).`,
        sourceContentHash: targetEvent.newSourceHash,
        createdAt: nowIso,
      }));
      if (newEvents.length > 0) {
        setAttestations((prev) => [...newEvents, ...prev]);
      }
      return;
    }

    const res = await fetch(
      `/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/drift/${encodeURIComponent(payload.driftEventId)}/acknowledge`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nextStatus: payload.nextStatus,
          note: payload.note || null,
        }),
      },
    );
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(body.error ?? 'Failed to acknowledge drift event.');
    }

    const nowIso = new Date().toISOString();
    setDriftEvents((prev) =>
      prev.map((ev) =>
        ev.id === payload.driftEventId
          ? { ...ev, acknowledgedAt: nowIso, acknowledgedByEmail: actorEmail }
          : ev,
      ),
    );
    setResponses((prev) =>
      prev.map((item) => {
        if (item.policyId !== targetEvent.policyId) return item;
        return {
          ...item,
          readinessStatus:
            item.readinessStatus === 'drift_review_required'
              ? payload.nextStatus
              : item.readinessStatus,
          pinnedPolicyRevisionHash: targetEvent.newRevisionHash,
          pinnedSourceContentHash: targetEvent.newSourceHash,
          attestedAt: nowIso,
          attestedByEmail: actorEmail,
          updatedAt: nowIso,
        };
      }),
    );
  }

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

  async function handleBulkApply() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    const patch: {
      ownerName?: string | null;
      dueDate?: string | null;
      priority?: RemediationPriority;
      controlRef?: string | null;
    } = {};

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
      if (mode === 'demo') {
        const idSet = new Set(ids);
        const nowIso = new Date().toISOString();
        setResponses((prev) =>
          prev.map((item) => {
            if (!idSet.has(item.id)) return item;
            return {
              ...item,
              ownerName: patch.ownerName !== undefined ? patch.ownerName : item.ownerName,
              dueDate: patch.dueDate !== undefined ? patch.dueDate : item.dueDate,
              priority: patch.priority !== undefined ? patch.priority : item.priority,
              controlRef: patch.controlRef !== undefined ? patch.controlRef : item.controlRef,
              updatedAt: nowIso,
            };
          }),
        );
        setSelectedIds(new Set());
        setBulkOwner('');
        setBulkDueDate('');
        setBulkPriority('');
        setBulkControlRef('');
        setBulkFeedback({
          kind: 'ok',
          text: `Updated ${ids.length} selected obligation(s) in your sample session.`,
        });
        return;
      }

      const res = await fetch(
        `/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/responses/bulk`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ responseIds: ids, patch }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        updatedCount?: number;
        updated?: ObligationResponseRecord[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(body.updated)) {
        throw new Error(body.error ?? 'Failed to apply bulk assignment.');
      }
      const updatedMap = new Map(body.updated.map((item) => [item.id, item]));
      setResponses((prev) => prev.map((item) => updatedMap.get(item.id) ?? item));
      setSelectedIds(new Set());
      setBulkOwner('');
      setBulkDueDate('');
      setBulkPriority('');
      setBulkControlRef('');
      setBulkFeedback({
        kind: 'ok',
        text: `Updated ${body.updatedCount ?? body.updated.length} obligation(s).`,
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

  const combinedTrail = useMemo(() => {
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

  const exportActions = (
    <div className="wb-export-group">
      {mode === 'workspace' ? (
        <>
          <a
            href={`/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/export?format=html&view=executive`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
          >
            <IconPrinter size={14} />
            <span>Board Brief (Print/PDF)</span>
          </a>
          <a
            href={`/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/export?format=csv`}
            className="btn btn-secondary btn-sm"
          >
            <IconDownload size={14} />
            <span>CSV</span>
          </a>
          <a
            href={`/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/export?format=md`}
            className="btn btn-secondary btn-sm"
          >
            <span>MD</span>
          </a>
          <a
            href={`/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/export?format=json`}
            className="btn btn-secondary btn-sm"
          >
            <span>JSON</span>
          </a>
        </>
      ) : (
        <>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => handleDemoExport('html', 'executive')}
          >
            <IconPrinter size={14} />
            <span>Board Brief (Print/PDF)</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => handleDemoExport('csv', 'full')}
          >
            <IconDownload size={14} />
            <span>CSV</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => handleDemoExport('md', 'full')}
          >
            <span>MD</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => handleDemoExport('json', 'full')}
          >
            <span>JSON</span>
          </button>
          {onResetDemo ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onResetDemo}>
              <IconRefreshCw size={14} />
              <span>Reset sample</span>
            </button>
          ) : null}
        </>
      )}
    </div>
  );

  return (
    <div className="wb-shell">
      <PageIntro
        eyebrow={
          mode === 'workspace' ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <Link href="/workspaces" className="wb-back-link">
                <IconArrowLeft size={13} />
                <span>{orgName}</span>
              </Link>
              <span>·</span>
              <span>Role: {actorRole}</span>
              <span>·</span>
              <span>
                Catalog <code>{detail.assessment.catalogVersion.slice(0, 12)}…</code>
              </span>
            </span>
          ) : (
            <span>
              {orgName} · Catalog <code>{detail.assessment.catalogVersion.slice(0, 12)}…</code>
            </span>
          )
        }
        title={detail.assessment.title}
        meta={
          detail.assessment.matterOrSystemRef
            ? `Ref: ${detail.assessment.matterOrSystemRef} · ${metrics.totalPolicies} instruments · ${metrics.total} tracked items`
            : `${metrics.totalPolicies} instruments · ${metrics.total} tracked items`
        }
        actions={exportActions}
      />

      {archived ? (
        <div className="audit-banner wb-archived-banner" role="status" data-print-hidden>
          <IconLock size={14} aria-hidden="true" />
          <div className="wb-archived-banner-body">
            <p>
              <strong>Archived assessment: read-only.</strong> Readiness records, bulk assignments
              and drift acknowledgements are locked. Exports and the audit trail remain available.
            </p>
            {canReactivate ? (
              <div className="wb-archived-banner-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={reactivateAssessment}
                  disabled={reactivating}
                >
                  {reactivating ? 'Reactivating…' : 'Reactivate assessment'}
                </button>
                {reactivateError ? (
                  <span className="wb-cell-sub" role="alert">
                    {reactivateError}
                  </span>
                ) : null}
              </div>
            ) : (
              <p className="wb-cell-sub">An auditor or workspace owner can reactivate it.</p>
            )}
          </div>
        </div>
      ) : null}

      <nav className="wb-tabs-bar" role="tablist" aria-label="Assessment views" data-print-hidden>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          className="wb-tab"
          onClick={() => switchTab('overview')}
        >
          <span>Overview</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tracker'}
          className="wb-tab"
          onClick={() => switchTab('tracker')}
        >
          <span>Obligation Tracker</span>
          <span className="wb-tab-chip">{metrics.total}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'gaps'}
          className="wb-tab"
          onClick={() => switchTab('gaps')}
        >
          <span>Gaps &amp; Remediation</span>
          {metrics.openGapsCount > 0 ? (
            <span className="wb-tab-chip wb-tab-chip--gap">{metrics.openGapsCount}</span>
          ) : null}
          {metrics.driftReviewRequired > 0 ? (
            <span className="wb-tab-chip wb-tab-chip--drift">
              {metrics.driftReviewRequired} drift
            </span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audit'}
          className="wb-tab"
          onClick={() => switchTab('audit')}
        >
          <span>Audit Trail</span>
          <span className="wb-tab-chip">{attestations.length + driftEvents.length}</span>
        </button>
      </nav>

      {activeTab === 'overview' ? (
        <div className="wb-overview-stack">
          <ReadinessKpiRail
            total={metrics.total}
            evidenceRecorded={metrics.evidenceRecorded}
            gapIdentified={metrics.gapIdentified}
            driftReviewRequired={metrics.driftReviewRequired}
            notApplicable={metrics.notApplicable}
            notAssessed={metrics.notAssessed}
            onSelectStatus={(status: ReadinessStatusKey | null) =>
              jumpToTrackerWith({ status: status ?? 'all' })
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
              jumpToTrackerWith({ status: status ?? 'all' })
            }
          />

          <DriftPanel
            mode={mode}
            assessmentId={assessmentId}
            actorRole={actorRole}
            archived={archived}
            driftEvents={driftEvents}
            policiesById={policiesById}
            onAcknowledge={handleAcknowledgeDrift}
            onInspectPolicy={(policyId) =>
              jumpToTrackerWith({ status: 'drift_review_required', search: policyId })
            }
          />

          <AustraliaReadinessMap
            mode="readiness"
            stats={metrics.byJurisdiction}
            selectedJurisdiction={jurisdictionFilter === 'all' ? null : jurisdictionFilter}
            onSelectJurisdiction={(jur) => {
              if (jur) {
                jumpToTrackerWith({ jurisdiction: jur });
              } else {
                setJurisdictionFilter('all');
              }
            }}
          />

          <div className="breakdown-grid">
            <FacetBreakdownChart
              eyebrow="Regulatory authority"
              title="By legal force"
              items={metrics.byLegalForce}
              mode="readiness"
              onSelectKey={(key) => jumpToTrackerWith({ legalForce: key ?? 'all' })}
            />
            <FacetBreakdownChart
              eyebrow="Governance domain"
              title="By theme"
              items={metrics.byTheme}
              mode="readiness"
              initialLimit={10}
              onSelectKey={(key) => jumpToTrackerWith({ theme: key ?? 'all' })}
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
                onClick={() => switchTab('audit')}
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
      ) : null}

      {activeTab === 'tracker' ? (
        <div className="wb-overview-stack">
          <section className="wb-filter-bar" aria-label="Filter obligations">
            <div className="wb-filter-primary">
              <div className="wb-search-wrap">
                <IconSearch size={15} className="wb-search-icon" />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="input wb-search-input"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.currentTarget.blur();
                    }
                  }}
                  placeholder="Search title, actor, quote, locator, control ref, owner…"
                  aria-label="Search obligations"
                />
                <span className="wb-search-kbd" aria-hidden="true">
                  /
                </span>
              </div>

              <select
                className="wb-filter-select"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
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
                value={jurisdictionFilter}
                onChange={(event) => setJurisdictionFilter(event.target.value)}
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
                value={legalForceFilter}
                onChange={(event) => setLegalForceFilter(event.target.value)}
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
                value={sortMode}
                onChange={(event) => setSortMode(event.target.value as SortMode)}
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
                value={modalityFilter}
                onChange={(event) => setModalityFilter(event.target.value)}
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
                value={themeFilter}
                onChange={(event) => setThemeFilter(event.target.value)}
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
                value={priorityFilter}
                onChange={(event) => setPriorityFilter(event.target.value)}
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
                value={ownerFilter}
                onChange={(event) => setOwnerFilter(event.target.value)}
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
                value={dueWindowFilter}
                onChange={(event) => setDueWindowFilter(event.target.value as DueWindowFilter)}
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
                    onClick={resetAllFilters}
                  >
                    Reset filters
                  </button>
                ) : null}
              </div>
              <p className="label tabular">
                Showing {filteredTrackerRows.length} of {trackerRows.length} obligations
              </p>
            </div>
          </section>

          {canEdit && selectedIds.size > 0 ? (
            <section className="wb-bulk-bar" aria-label="Bulk assignment bar">
              <div className="wb-bulk-head">
                <div>
                  <span className="page-eyebrow" style={{ color: 'var(--primary)' }}>
                    Bulk assignment · {selectedIds.size} selected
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
                  onClick={handleBulkApply}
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
              style={{ marginBlock: 0 }}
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
                    <th>Instrument &amp; Obligation</th>
                    <th>Readiness Status</th>
                    <th>Owner &amp; Control Ref</th>
                    <th>Due &amp; Priority</th>
                    <th>Source SHA-256</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrackerRows.map((row) => {
                    const railColor = JD_COLOR_VARS[row.jurisdiction] ?? 'var(--primary)';
                    const responseId = row.response?.id ?? null;
                    const isSelected = responseId !== null && selectedIds.has(responseId);
                    const bindingModality =
                      row.modality === 'must' ||
                      row.modality === 'must_not' ||
                      row.modality === 'prohibited';

                    return (
                      <tr
                        key={row.key}
                        className={isSelected ? 'wb-row--selected' : ''}
                        style={{ '--rail-color': railColor } as React.CSSProperties}
                      >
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

                        <td className="wb-row-rail-cell">
                          <button
                            type="button"
                            className="wb-row-trigger"
                            onClick={(event) => openDrawerForRow(row, event.currentTarget)}
                          >
                            <span className="wb-instrument-eyebrow">
                              <span
                                className="jd-dot"
                                style={{ background: railColor }}
                                aria-hidden="true"
                              />
                              <span>{getJurisdictionLabel(row.jurisdiction)}</span>
                              <span>·</span>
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

                        <td>
                          <span className="wb-mobile-label">Readiness Status</span>
                          <div className="wb-cell-stack">
                            <StatusPill status={row.readinessStatus} compact />
                            {row.response?.attestedAt ? (
                              <span className="wb-cell-sub tabular">
                                Attested {row.response.attestedAt.slice(0, 10)}
                              </span>
                            ) : (
                              <span className="wb-cell-sub">Not attested</span>
                            )}
                          </div>
                        </td>

                        <td>
                          <span className="wb-mobile-label">Owner &amp; Control Ref</span>
                          <div className="wb-cell-stack">
                            <span style={{ fontWeight: row.ownerName ? 600 : 400 }}>
                              {row.ownerName || 'Unassigned'}
                            </span>
                            {row.controlRef ? (
                              <span className="control-ref-badge">{row.controlRef}</span>
                            ) : null}
                            <span className="wb-cell-sub tabular">
                              {row.response?.evidenceLinks.length ?? 0} evidence link
                              {(row.response?.evidenceLinks.length ?? 0) === 1 ? '' : 's'}
                            </span>
                          </div>
                        </td>

                        <td>
                          <span className="wb-mobile-label">Due &amp; Priority</span>
                          <div className="wb-cell-stack">
                            <span className={`priority-tag priority-tag--${row.priority}`}>
                              {getPriorityLabel(row.priority)}
                            </span>
                            {row.dueDate ? (
                              <span className="wb-cell-sub tabular">Due {row.dueDate}</span>
                            ) : (
                              <span className="wb-cell-sub">No due date</span>
                            )}
                            {row.isOverdue ? (
                              <span className="overdue-flag">
                                <IconClock size={12} />
                                <span>Overdue</span>
                              </span>
                            ) : null}
                          </div>
                        </td>

                        <td>
                          <span className="wb-mobile-label">Source SHA-256</span>
                          <div className="wb-cell-stack">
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
                            {row.activeDriftEvent && !row.activeDriftEvent.acknowledgedAt ? (
                              <span className="overdue-flag">
                                <IconAlertOctagon size={12} />
                                <span>Drift</span>
                              </span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {activeTab === 'gaps' ? (
        <GapRegister
          mode={mode}
          assessmentId={assessmentId}
          rows={trackerRows}
          todayDate={todayDate}
          onOpenRow={openDrawerForRow}
          onExportCsv={mode === 'demo' ? () => handleDemoExport('csv', 'gaps') : undefined}
          onPrintBrief={mode === 'demo' ? () => handleDemoExport('html', 'gaps') : undefined}
        />
      ) : null}

      {activeTab === 'audit' ? (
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
      ) : null}

      <ObligationDrawer
        mode={mode}
        assessmentId={assessmentId}
        actorRole={actorRole}
        archived={archived}
        row={activeDrawerRow}
        initialEvents={attestations}
        onClose={closeDrawer}
        onSave={handleSaveObligation}
        onAcknowledgeDrift={handleAcknowledgeDrift}
        returnFocusTo={drawerTriggerRef.current}
      />

      <p className="audit-notice">
        Policai Audit provides structured primary-source records, SHA-256 verification fingerprints,
        and human-owned internal readiness tracking only. It does not provide legal advice or
        automated compliance determinations.
      </p>
    </div>
  );
}

export interface DemoWorkspaceShellProps {
  orgName: string;
  actorRole: OrgRole;
  actorEmail: string;
  initialDetail: AssessmentDetail;
  initialTab?: WorkbenchTab;
}

export function DemoWorkspaceShell({
  orgName,
  actorRole,
  actorEmail,
  initialDetail,
  initialTab = 'overview',
}: DemoWorkspaceShellProps) {
  const [resetVersion, setResetVersion] = useState(0);

  const handleReset = useCallback(() => {
    setResetVersion((prev) => prev + 1);
  }, []);

  return (
    <div>
      <aside className="sample-banner" role="region" aria-label="Sample workspace notice">
        <div className="sample-banner-copy">
          <span className="sample-banner-eyebrow">
            SAMPLE WORKSPACE · Read-Only Enterprise Preview
          </span>
          <p className="sample-banner-text">
            Fictional Australian organisation mapped to real Policai primary-sourced instruments.
            Edits, bulk assignments, and drift acknowledgements run locally in your browser and are
            not persisted.
          </p>
        </div>
        <div className="sample-banner-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleReset}>
            <IconRefreshCw size={14} />
            <span>Reset sample</span>
          </button>
          <Link href="/login" className="btn btn-sm">
            Start Free Workspace
          </Link>
          <Link href="/pack" className="btn btn-secondary btn-sm">
            Buy One-Off Pack
          </Link>
        </div>
      </aside>

      <AssessmentWorkbench
        key={resetVersion}
        mode="demo"
        orgName={orgName}
        actorRole={actorRole}
        actorEmail={actorEmail}
        detail={initialDetail}
        initialTab={initialTab}
        onResetDemo={handleReset}
      />
    </div>
  );
}
