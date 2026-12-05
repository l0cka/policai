'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  IconDownload,
  IconLock,
  IconPrinter,
  IconX,
} from '@/components/icons';
import { PageBar } from '@/components/layout/PageBar';
import {
  buildTrackerRows,
  computeDashboardMetrics,
  type TrackerRow,
} from '@/lib/analytics';
import {
  buildAuditPackDocument,
  renderAuditPackCsv,
  renderAuditPackHtml,
  renderAuditPackJson,
  renderAuditPackMarkdown,
  type ExportResponseOverlay,
  type ExportView,
} from '@/lib/export-pack';
import { CustomRulesPanel } from '@/components/review/CustomRulesPanel';
import { DocumentReviewTab } from '@/components/review/DocumentReviewTab';
import { AiSystemsTab } from '@/components/systems/AiSystemsTab';
import {
  computeSystemDriftImpacts,
  type AiSystemRecord,
} from '@/lib/ai-systems-types';
import type {
  DocumentReviewFindingRecord,
  DocumentReviewRecord,
  OrgCustomRule,
} from '@/lib/review-types';
import { hasMinimumRole, type OrgRole } from '@/lib/roles';
import type {
  AssessmentDetail,
  AttestationEventRecord,
  DriftEventRecord,
  ObligationResponseRecord,
} from '@/lib/workspace';
import type { DriftAcknowledgePayload } from './DriftPanel';
import { GapRegister } from './GapRegister';
import { ObligationDrawer, type ObligationSavePayload } from './ObligationDrawer';
import { WorkbenchAuditTrailTab } from './WorkbenchAuditTrailTab';
import { WorkbenchOverviewTab, type OverviewTrackerJump } from './WorkbenchOverviewTab';
import {
  WorkbenchTrackerTab,
  type BulkAssignmentPatch,
  type TrackerFilterState,
} from './WorkbenchTrackerTab';
import { parseInitialTab, VALID_TABS, WORKBENCH_TAB_ORDER, type WorkbenchTab } from './workbench-tabs';
import './workbench.css';

export type { WorkbenchTab };

const WORKBENCH_TAB_LABELS: Record<WorkbenchTab, string> = {
  overview: 'Overview',
  tracker: 'Obligation tracker',
  systems: 'AI systems',
  review: 'Document review',
  gaps: 'Gaps and remediation',
  audit: 'Audit trail',
};

export interface AssessmentWorkbenchProps {
  mode: 'workspace' | 'demo';
  orgName: string;
  actorRole: OrgRole;
  actorEmail: string;
  detail: AssessmentDetail;
  initialTab?: WorkbenchTab;
  initialTrackerFilters?: Partial<TrackerFilterState>;
  initialReviews?: readonly DocumentReviewRecord[];
  initialCustomRules?: readonly OrgCustomRule[];
  initialAiSystems?: readonly AiSystemRecord[];
}

const WORKFLOW_BAR_STORAGE_KEY = 'policai_audit_workflow_bar_dismissed_v1';

const DEFAULT_TRACKER_FILTERS: TrackerFilterState = {
  search: '',
  status: 'all',
  jurisdiction: 'all',
  legalForce: 'all',
  modality: 'all',
  theme: 'all',
  priority: 'all',
  owner: 'all',
  dueWindow: 'all',
  sortMode: 'default',
};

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
  initialTrackerFilters,
  initialReviews = [],
  initialCustomRules = [],
  initialAiSystems = [],
}: AssessmentWorkbenchProps) {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>(() => parseInitialTab(initialTab));
  const tabRefs = useRef(new Map<WorkbenchTab, HTMLButtonElement>());
  const [responses, setResponses] = useState<ObligationResponseRecord[]>(detail.responses);
  const [attestations, setAttestations] = useState<AttestationEventRecord[]>(detail.attestations);
  const [driftEvents, setDriftEvents] = useState<DriftEventRecord[]>(detail.driftEvents);
  const [reviews, setReviews] = useState<DocumentReviewRecord[]>(() => [...initialReviews]);
  const [customRules, setCustomRules] = useState<OrgCustomRule[]>(() => [...initialCustomRules]);
  const [aiSystems, setAiSystems] = useState<AiSystemRecord[]>(() => [...initialAiSystems]);
  const [filters, setFilters] = useState<TrackerFilterState>(() => ({
    ...DEFAULT_TRACKER_FILTERS,
    ...initialTrackerFilters,
  }));
  const [workflowBarDismissed, setWorkflowBarDismissed] = useState(false);
  const [customRulesDrawerOpen, setCustomRulesDrawerOpen] = useState(mode === 'demo');

  const [drawerRowKey, setDrawerRowKey] = useState<string | null>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);

  const [reactivating, setReactivating] = useState(false);
  const [reactivateError, setReactivateError] = useState<string | null>(null);

  const todayDate = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const assessmentId = detail.assessment.id;
  const archived = detail.assessment.status === 'archived';
  const canEdit = !archived && hasMinimumRole(actorRole, 'contributor');
  const canDeleteRules = !archived && hasMinimumRole(actorRole, 'auditor');
  const canReactivate = archived && mode === 'workspace' && hasMinimumRole(actorRole, 'auditor');

  const handleRouteFindingToGap = useCallback(
    (
      finding: DocumentReviewFindingRecord,
      updatedResponse?: ObligationResponseRecord | null,
    ) => {
      if (updatedResponse) {
        setResponses((prev) =>
          prev.some((row) => row.id === updatedResponse.id)
            ? prev.map((row) => (row.id === updatedResponse.id ? updatedResponse : row))
            : [...prev, updatedResponse],
        );
        return;
      }
      if (mode !== 'demo' || !finding.obligationId) return;
      const nowIso = new Date().toISOString();
      setResponses((prev) =>
        prev.map((row) => {
          if (row.obligationId !== finding.obligationId) return row;
          const noteLine = `Routed from Document Review: ${finding.suggestedAction}`;
          return {
            ...row,
            readinessStatus: 'gap_identified',
            priority: finding.severity === 'attention_required' ? 'high' : row.priority,
            remediationPlan: row.remediationPlan
              ? `${row.remediationPlan}\n${noteLine}`
              : noteLine,
            updatedAt: nowIso,
          };
        }),
      );
      setAttestations((prev) => [
        {
          id: `demo-route-${finding.id}-${Date.now()}`,
          responseId: finding.obligationId ?? finding.id,
          obligationId: finding.obligationId ?? finding.id,
          policyId: finding.policyId ?? detail.assessment.selectedPolicyIds[0] ?? 'custom',
          actorEmail,
          previousStatus: null,
          newStatus: 'gap_identified',
          note: `Routed from Document Review finding: ${finding.title}`,
          sourceContentHash: finding.sourceContentHash ?? detail.assessment.catalogVersion,
          createdAt: nowIso,
        },
        ...prev,
      ]);
    },
    [actorEmail, detail.assessment.catalogVersion, detail.assessment.selectedPolicyIds, mode],
  );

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
      setReactivateError(
        error instanceof Error ? error.message : 'Unable to reactivate this assessment.',
      );
      setReactivating(false);
    }
  }

  useEffect(() => {
    setResponses(detail.responses);
    setAttestations(detail.attestations);
    setDriftEvents(detail.driftEvents);
    setDrawerRowKey(null);
  }, [detail]);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(WORKFLOW_BAR_STORAGE_KEY) === '1') {
        setWorkflowBarDismissed(true);
      }
    } catch {
      setWorkflowBarDismissed(false);
    }
  }, []);

  const dismissWorkflowBar = useCallback(() => {
    setWorkflowBarDismissed(true);
    try {
      window.localStorage.setItem(WORKFLOW_BAR_STORAGE_KEY, '1');
    } catch {
      return;
    }
  }, []);

  const switchTab = useCallback((tab: WorkbenchTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(window.history.state, '', url.toString());
    }
  }, []);

  const focusTabButton = useCallback((tab: WorkbenchTab) => {
    switchTab(tab);
    tabRefs.current.get(tab)?.focus();
  }, [switchTab]);

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentTab: WorkbenchTab) => {
      const index = WORKBENCH_TAB_ORDER.indexOf(currentTab);
      if (index < 0) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        focusTabButton(WORKBENCH_TAB_ORDER[(index + 1) % WORKBENCH_TAB_ORDER.length]);
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        focusTabButton(
          WORKBENCH_TAB_ORDER[(index - 1 + WORKBENCH_TAB_ORDER.length) % WORKBENCH_TAB_ORDER.length],
        );
        return;
      }
      if (event.key === 'Home') {
        event.preventDefault();
        focusTabButton(WORKBENCH_TAB_ORDER[0]);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        focusTabButton(WORKBENCH_TAB_ORDER[WORKBENCH_TAB_ORDER.length - 1]);
      }
    },
    [focusTabButton],
  );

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

  const policiesById = useMemo(
    () => new Map(detail.catalog.policies.map((policy) => [policy.id, policy])),
    [detail.catalog.policies],
  );

  const policyTitlesById = useMemo(
    () =>
      Object.fromEntries(detail.catalog.policies.map((policy) => [policy.id, policy.title])),
    [detail.catalog.policies],
  );

  const driftImpactsBySystemId = useMemo(
    () => computeSystemDriftImpacts(aiSystems, responses, driftEvents, policyTitlesById),
    [aiSystems, driftEvents, policyTitlesById, responses],
  );

  const driftedSystemsCount = useMemo(
    () =>
      Object.values(driftImpactsBySystemId).filter((impact) => impact.openDriftCount > 0).length,
    [driftImpactsBySystemId],
  );

  const availableSystemObligations = useMemo(() => {
    const obligationsById = new Map(
      detail.catalog.obligations.map((obligation) => [obligation.id, obligation]),
    );
    return responses.map((response) => {
      const obligation = obligationsById.get(response.obligationId);
      const policy = policiesById.get(response.policyId);
      return {
        id: response.obligationId,
        policyId: response.policyId,
        policyTitle: policy?.title ?? response.policyId,
        action: obligation?.action ?? response.obligationId,
      };
    });
  }, [detail.catalog.obligations, policiesById, responses]);

  const availableSystemReviews = useMemo(
    () =>
      reviews.map((review) => ({
        id: review.id,
        documentName: review.documentName,
      })),
    [reviews],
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
    [
      detail.catalog.obligations,
      detail.catalog.policies,
      detail.catalog.ruleScopes,
      driftEvents,
      responses,
      todayDate,
    ],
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

  const updateFilters = useCallback((patch: Partial<TrackerFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetAllFilters = useCallback(() => {
    setFilters(DEFAULT_TRACKER_FILTERS);
  }, []);

  const jumpToTrackerWith = useCallback(
    (patch: OverviewTrackerJump) => {
      setFilters((prev) => ({
        ...prev,
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.jurisdiction !== undefined ? { jurisdiction: patch.jurisdiction } : {}),
        ...(patch.legalForce !== undefined ? { legalForce: patch.legalForce } : {}),
        ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
        ...(patch.search !== undefined ? { search: patch.search } : {}),
      }));
      switchTab('tracker');
    },
    [switchTab],
  );

  const activeDrawerRow = useMemo(
    () => (drawerRowKey ? trackerRows.find((row) => row.key === drawerRowKey) ?? null : null),
    [drawerRowKey, trackerRows],
  );

  const openDrawerForRow = useCallback((row: TrackerRow, triggerEl?: HTMLElement | null) => {
    drawerTriggerRef.current = triggerEl ?? null;
    setDrawerRowKey(row.key);
  }, []);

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
      aiSystems,
      documentReviews: reviews,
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

  async function handleBulkApply(
    responseIds: string[],
    patch: BulkAssignmentPatch,
  ): Promise<{ updatedCount: number }> {
    if (mode === 'demo') {
      const idSet = new Set(responseIds);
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
      return { updatedCount: responseIds.length };
    }

    const res = await fetch(
      `/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/responses/bulk`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ responseIds, patch }),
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
    return { updatedCount: body.updatedCount ?? body.updated.length };
  }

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
            <span>Board brief</span>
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
            <span>Board brief</span>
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
        </>
      )}
    </div>
  );

  return (
    <div className="wb-shell">
      <PageBar
        breadcrumb={
          <>
            {mode === 'workspace' ? (
              <Link href="/workspaces">{orgName}</Link>
            ) : (
              <span>{orgName}</span>
            )}
            <span aria-hidden="true">/</span>
          </>
        }
        title={detail.assessment.title}
        count={
          <span className="wb-bar-meta">
            {detail.assessment.matterOrSystemRef ? (
              <span>Ref {detail.assessment.matterOrSystemRef}</span>
            ) : null}
            <span>{metrics.totalPolicies} instruments</span>
            <span>{metrics.total} tracked items</span>
            {mode === 'workspace' ? <span>Role: {actorRole}</span> : null}
            <span>
              Catalog <code>{detail.assessment.catalogVersion.slice(0, 12)}</code>
            </span>
          </span>
        }
        actions={exportActions}
      >
        {!workflowBarDismissed ? (
          <div className="wb-workflow-bar" role="region" aria-label="Assessment workflow guide" data-print-hidden>
            <ol className="wb-workflow-steps">
              <li>
                <button
                  type="button"
                  className={
                    activeTab === 'tracker'
                      ? 'wb-workflow-step wb-workflow-step--active'
                      : 'wb-workflow-step'
                  }
                  onClick={() => switchTab('tracker')}
                >
                  1. Track obligations
                </button>
              </li>
              <li className="wb-workflow-arrow" aria-hidden="true">
                →
              </li>
              <li>
                <button
                  type="button"
                  className={
                    activeTab === 'systems'
                      ? 'wb-workflow-step wb-workflow-step--active'
                      : 'wb-workflow-step'
                  }
                  onClick={() => switchTab('systems')}
                >
                  2. Map AI systems
                </button>
              </li>
              <li className="wb-workflow-arrow" aria-hidden="true">
                →
              </li>
              <li>
                <button
                  type="button"
                  className={
                    activeTab === 'review'
                      ? 'wb-workflow-step wb-workflow-step--active'
                      : 'wb-workflow-step'
                  }
                  onClick={() => switchTab('review')}
                >
                  3. Triage draft docs
                </button>
              </li>
              <li className="wb-workflow-arrow" aria-hidden="true">
                →
              </li>
              <li>
                <button
                  type="button"
                  className={
                    activeTab === 'gaps'
                      ? 'wb-workflow-step wb-workflow-step--active'
                      : 'wb-workflow-step'
                  }
                  onClick={() => switchTab('gaps')}
                >
                  4. Close gaps &amp; drift
                </button>
              </li>
              <li className="wb-workflow-arrow" aria-hidden="true">
                →
              </li>
              <li>
                {mode === 'workspace' ? (
                  <a
                    href={`/api/workspaces/assessments/${encodeURIComponent(assessmentId)}/export?format=html&view=executive`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="wb-workflow-step"
                  >
                    5. Export brief
                  </a>
                ) : (
                  <button
                    type="button"
                    className="wb-workflow-step"
                    onClick={() => handleDemoExport('html', 'executive')}
                  >
                    5. Export brief
                  </button>
                )}
              </li>
            </ol>
            <button
              type="button"
              className="wb-workflow-dismiss"
              aria-label="Dismiss workflow guide"
              onClick={dismissWorkflowBar}
            >
              <IconX size={14} />
            </button>
          </div>
        ) : null}

        <nav className="wb-tabs-bar" role="tablist" aria-label="Assessment views" data-print-hidden>
          {WORKBENCH_TAB_ORDER.map((tab) => {
            const selected = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                id={`wb-tab-${tab}`}
                aria-controls={`wb-panel-${tab}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                ref={(el) => {
                  if (el) tabRefs.current.set(tab, el);
                  else tabRefs.current.delete(tab);
                }}
                className="wb-tab"
                onClick={() => switchTab(tab)}
                onKeyDown={(event) => handleTabKeyDown(event, tab)}
              >
                <span>{WORKBENCH_TAB_LABELS[tab]}</span>
                {tab === 'tracker' ? <span className="wb-tab-chip">{metrics.total}</span> : null}
                {tab === 'systems' ? (
                  <>
                    {aiSystems.length > 0 ? (
                      <span className="wb-tab-chip">{aiSystems.length}</span>
                    ) : null}
                    {driftedSystemsCount > 0 ? (
                      <span className="wb-tab-chip wb-tab-chip--drift">
                        {driftedSystemsCount} drift
                      </span>
                    ) : null}
                  </>
                ) : null}
                {tab === 'review' && reviews.length > 0 ? (
                  <span className="wb-tab-chip">{reviews.length}</span>
                ) : null}
                {tab === 'gaps' ? (
                  <>
                    {metrics.openGapsCount > 0 ? (
                      <span className="wb-tab-chip wb-tab-chip--gap">{metrics.openGapsCount}</span>
                    ) : null}
                    {metrics.driftReviewRequired > 0 ? (
                      <span className="wb-tab-chip wb-tab-chip--drift">
                        {metrics.driftReviewRequired} drift
                      </span>
                    ) : null}
                  </>
                ) : null}
                {tab === 'audit' ? (
                  <span className="wb-tab-chip">{attestations.length + driftEvents.length}</span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </PageBar>

      <div className="wb-body">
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

        {activeTab === 'overview' ? (
          <section
            role="tabpanel"
            id={`wb-panel-overview`}
            aria-labelledby={`wb-tab-overview`}
          >
            <WorkbenchOverviewTab
              mode={mode}
              assessmentId={assessmentId}
              actorRole={actorRole}
              archived={archived}
              metrics={metrics}
              driftEvents={driftEvents}
              attestations={attestations}
              policiesById={policiesById}
              selectedJurisdiction={filters.jurisdiction === 'all' ? null : filters.jurisdiction}
              onClearJurisdiction={() => updateFilters({ jurisdiction: 'all' })}
              onJumpToTracker={jumpToTrackerWith}
              onOpenAuditTrail={() => switchTab('audit')}
              onAcknowledgeDrift={handleAcknowledgeDrift}
            />
          </section>
        ) : null}

        {activeTab === 'tracker' ? (
          <section
            role="tabpanel"
            id={`wb-panel-tracker`}
            aria-labelledby={`wb-tab-tracker`}
          >
            <WorkbenchTrackerTab
              assessmentId={assessmentId}
              mode={mode}
              canEdit={canEdit}
              todayDate={todayDate}
              trackerRows={trackerRows}
              filters={filters}
              onUpdateFilters={updateFilters}
              onResetFilters={resetAllFilters}
              onOpenRow={openDrawerForRow}
              onBulkApply={handleBulkApply}
            />
          </section>
        ) : null}

        {activeTab === 'systems' ? (
          <section
            role="tabpanel"
            id={`wb-panel-systems`}
            aria-labelledby={`wb-tab-systems`}
          >
            <AiSystemsTab
              assessmentId={assessmentId}
              isDemo={mode === 'demo'}
              isArchived={archived}
              actorRole={actorRole}
              initialSystems={aiSystems}
              driftImpactsBySystemId={driftImpactsBySystemId}
              availableObligations={availableSystemObligations}
              availableReviews={availableSystemReviews}
              onJumpToObligation={(obligationId) => {
                const targetRow = trackerRows.find(
                  (row) =>
                    row.obligation?.id === obligationId ||
                    row.response?.obligationId === obligationId,
                );
                switchTab('tracker');
                if (targetRow) {
                  setDrawerRowKey(targetRow.key);
                }
              }}
              onJumpToReview={() => switchTab('review')}
              onSystemsChange={setAiSystems}
            />
          </section>
        ) : null}

        {activeTab === 'review' ? (
          <div
            role="tabpanel"
            id={`wb-panel-review`}
            aria-labelledby={`wb-tab-review`}
            style={{ display: 'grid', gap: 'var(--space-6)' }}
          >
            <DocumentReviewTab
              mode={mode}
              assessmentId={assessmentId}
              canEdit={canEdit}
              archived={archived}
              catalog={detail.catalog}
              scopedPolicyIds={detail.assessment.selectedPolicyIds}
              initialReviews={reviews}
              customRules={customRules}
              onReviewsChange={setReviews}
              onRouteToGap={handleRouteFindingToGap}
              customRulesOpen={customRulesDrawerOpen}
              onToggleCustomRules={() => setCustomRulesDrawerOpen((open) => !open)}
            />
            {customRulesDrawerOpen ? (
              <section
                className="review-rules-drawer"
                aria-label="Organisation custom rules"
              >
                {mode === 'workspace' ? (
                  <div className="review-rules-drawer-head">
                    <span className="review-meta-note">
                      Rules saved here apply immediately to document reviews across your workspace.
                    </span>
                    <div className="review-composer-actions">
                      <Link href="/workspaces#custom-rules" className="btn btn-ghost btn-sm">
                        Open in workspace settings
                      </Link>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setCustomRulesDrawerOpen(false)}
                      >
                        <IconX size={14} />
                        <span>Hide</span>
                      </button>
                    </div>
                  </div>
                ) : null}
                <CustomRulesPanel
                  mode={mode}
                  canEdit={canEdit}
                  canDelete={canDeleteRules}
                  initialRules={customRules}
                  onRulesChange={setCustomRules}
                />
              </section>
            ) : null}
          </div>
        ) : null}

        {activeTab === 'gaps' ? (
          <section
            role="tabpanel"
            id={`wb-panel-gaps`}
            aria-labelledby={`wb-tab-gaps`}
          >
            <GapRegister
              mode={mode}
              assessmentId={assessmentId}
              rows={trackerRows}
              todayDate={todayDate}
              onOpenRow={openDrawerForRow}
              onExportCsv={mode === 'demo' ? () => handleDemoExport('csv', 'gaps') : undefined}
              onPrintBrief={mode === 'demo' ? () => handleDemoExport('html', 'gaps') : undefined}
            />
          </section>
        ) : null}

        {activeTab === 'audit' ? (
          <section
            role="tabpanel"
            id={`wb-panel-audit`}
            aria-labelledby={`wb-tab-audit`}
          >
            <WorkbenchAuditTrailTab
              attestations={attestations}
              driftEvents={driftEvents}
              policiesById={policiesById}
            />
          </section>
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
    </div>
  );
}
