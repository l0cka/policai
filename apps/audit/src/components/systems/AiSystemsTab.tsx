'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  IconAlertOctagon,
  IconAlertTriangle,
  IconArrowRight,
  IconFileText,
  IconLock,
  IconPlus,
  IconSearch,
  IconShield,
  IconTrash,
  IconX,
} from '@/components/icons';
import { formatAuditDate } from '@/components/packs/pack-explorer-helpers';
import { AuditFeatureIcon } from '@/components/visuals/AuditVisuals';
import './systems.css';

export type AiSystemDeploymentStatus = 'planned' | 'pilot' | 'production' | 'retired';
export type AiSystemRiskTier = 'low' | 'medium' | 'high' | 'critical';
export type AiSystemDataClassification =
  | 'public'
  | 'internal'
  | 'confidential_client'
  | 'personal_information'
  | 'court_restricted';

export interface AiSystemRecord {
  id: string;
  orgId: string;
  assessmentId: string;
  name: string;
  vendor: string;
  modelOrPlatform: string;
  deploymentStatus: AiSystemDeploymentStatus;
  riskTier: AiSystemRiskTier;
  ownerName: string;
  ownerEmail: string;
  dataClassification: AiSystemDataClassification;
  usesAdmApp17: boolean;
  purposeSummary: string;
  linkedObligationIds: string[];
  linkedReviewIds: string[];
  lastReviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiSystemDriftImpact {
  systemId: string;
  openDriftCount: number;
  impactedPolicyIds: string[];
  impactedPolicyTitles: string[];
  impactedObligationIds: string[];
}

export interface AiSystemsTabProps {
  assessmentId: string;
  isDemo: boolean;
  isArchived: boolean;
  actorRole: 'viewer' | 'contributor' | 'auditor' | 'owner';
  initialSystems: AiSystemRecord[];
  driftImpactsBySystemId: Record<string, AiSystemDriftImpact>;
  availableObligations: Array<{
    id: string;
    policyId: string;
    policyTitle: string;
    action: string;
  }>;
  availableReviews: Array<{
    id: string;
    documentName: string;
  }>;
  onJumpToObligation?: (obligationId: string) => void;
  onJumpToReview?: (reviewId: string) => void;
  onSystemsChange?: (systems: AiSystemRecord[]) => void;
}

export interface AiSystemsFilterState {
  search: string;
  riskTier: 'all' | AiSystemRiskTier;
  deploymentStatus: 'all' | AiSystemDeploymentStatus;
  admOnly: boolean;
  driftOnly: boolean;
}

export interface AiSystemsKpiSummary {
  total: number;
  inProduction: number;
  admCount: number;
  driftImpactedCount: number;
}

export interface CreateAiSystemDraft {
  name: string;
  vendor: string;
  modelOrPlatform: string;
  deploymentStatus: AiSystemDeploymentStatus;
  riskTier: AiSystemRiskTier;
  ownerName: string;
  ownerEmail: string;
  dataClassification: AiSystemDataClassification;
  usesAdmApp17: boolean;
  purposeSummary: string;
  linkedObligationIds: string[];
  linkedReviewIds: string[];
}

export interface CreateAiSystemActionInput {
  assessmentId: string;
  isDemo: boolean;
  canMutate: boolean;
  draft: CreateAiSystemDraft;
  orgId?: string;
  fetchImpl?: typeof fetch;
}

export interface UpdateAiSystemStatusActionInput {
  assessmentId: string;
  isDemo: boolean;
  canMutate: boolean;
  system: AiSystemRecord;
  deploymentStatus: AiSystemDeploymentStatus;
  fetchImpl?: typeof fetch;
}

export interface DeleteAiSystemActionInput {
  assessmentId: string;
  isDemo: boolean;
  canDelete: boolean;
  systemId: string;
  fetchImpl?: typeof fetch;
}

export const AI_SYSTEM_DEPLOYMENT_STATUSES: readonly AiSystemDeploymentStatus[] = [
  'planned',
  'pilot',
  'production',
  'retired',
];

export const AI_SYSTEM_RISK_TIERS: readonly AiSystemRiskTier[] = [
  'low',
  'medium',
  'high',
  'critical',
];

export const AI_SYSTEM_DATA_CLASSIFICATIONS: readonly AiSystemDataClassification[] = [
  'public',
  'internal',
  'confidential_client',
  'personal_information',
  'court_restricted',
];

export const DEPLOYMENT_STATUS_LABELS: Record<AiSystemDeploymentStatus, string> = {
  planned: 'Planned',
  pilot: 'Pilot',
  production: 'Production',
  retired: 'Retired',
};

export const RISK_TIER_LABELS: Record<AiSystemRiskTier, string> = {
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
  critical: 'Critical risk',
};

export const DATA_CLASSIFICATION_LABELS: Record<AiSystemDataClassification, string> = {
  public: 'Public',
  internal: 'Internal',
  confidential_client: 'Confidential client',
  personal_information: 'Personal information',
  court_restricted: 'Court-restricted',
};

export const DEFAULT_AI_SYSTEMS_FILTER_STATE: AiSystemsFilterState = {
  search: '',
  riskTier: 'all',
  deploymentStatus: 'all',
  admOnly: false,
  driftOnly: false,
};

const EMPTY_DRAFT: CreateAiSystemDraft = {
  name: '',
  vendor: '',
  modelOrPlatform: '',
  deploymentStatus: 'pilot',
  riskTier: 'medium',
  ownerName: '',
  ownerEmail: '',
  dataClassification: 'internal',
  usesAdmApp17: false,
  purposeSummary: '',
  linkedObligationIds: [],
  linkedReviewIds: [],
};

function makeClientSystemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sys-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function canMutateAiSystems(
  actorRole: AiSystemsTabProps['actorRole'],
  isArchived: boolean,
): boolean {
  return !isArchived && actorRole !== 'viewer';
}

export function canDeleteAiSystems(
  actorRole: AiSystemsTabProps['actorRole'],
  isArchived: boolean,
): boolean {
  return !isArchived && (actorRole === 'auditor' || actorRole === 'owner');
}

export function computeAiSystemsKpis(
  systems: readonly AiSystemRecord[],
  driftImpactsBySystemId: Record<string, AiSystemDriftImpact>,
): AiSystemsKpiSummary {
  let inProduction = 0;
  let admCount = 0;
  let driftImpactedCount = 0;

  for (const system of systems) {
    if (system.deploymentStatus === 'production') {
      inProduction += 1;
    }
    if (system.usesAdmApp17) {
      admCount += 1;
    }
    if ((driftImpactsBySystemId[system.id]?.openDriftCount ?? 0) > 0) {
      driftImpactedCount += 1;
    }
  }

  return {
    total: systems.length,
    inProduction,
    admCount,
    driftImpactedCount,
  };
}

export function filterAiSystems(
  systems: readonly AiSystemRecord[],
  filters: AiSystemsFilterState,
  driftImpactsBySystemId: Record<string, AiSystemDriftImpact>,
): AiSystemRecord[] {
  const needle = filters.search.trim().toLowerCase();

  return systems.filter((system) => {
    if (filters.riskTier !== 'all' && system.riskTier !== filters.riskTier) {
      return false;
    }
    if (
      filters.deploymentStatus !== 'all' &&
      system.deploymentStatus !== filters.deploymentStatus
    ) {
      return false;
    }
    if (filters.admOnly && !system.usesAdmApp17) {
      return false;
    }
    if (filters.driftOnly && (driftImpactsBySystemId[system.id]?.openDriftCount ?? 0) <= 0) {
      return false;
    }
    if (needle) {
      const haystack = [
        system.name,
        system.vendor,
        system.modelOrPlatform,
        system.ownerName,
        system.ownerEmail,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(needle)) {
        return false;
      }
    }
    return true;
  });
}

function dedupeIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export async function createAiSystemAction(
  input: CreateAiSystemActionInput,
): Promise<AiSystemRecord> {
  if (!input.canMutate) {
    throw new Error('This assessment is read-only. Registering AI systems is disabled.');
  }

  const name = input.draft.name.trim();
  if (name.length < 2 || name.length > 160) {
    throw new Error('System name must be between 2 and 160 characters.');
  }

  const vendor = input.draft.vendor.trim();
  if (vendor.length < 2 || vendor.length > 120) {
    throw new Error('Vendor name must be between 2 and 120 characters.');
  }

  const modelOrPlatform = input.draft.modelOrPlatform.trim();
  if (modelOrPlatform.length < 2 || modelOrPlatform.length > 120) {
    throw new Error('Model or platform must be between 2 and 120 characters.');
  }

  const ownerName = input.draft.ownerName.trim();
  if (ownerName.length < 2 || ownerName.length > 120) {
    throw new Error('Owner name must be between 2 and 120 characters.');
  }

  const ownerEmail = input.draft.ownerEmail.trim();
  if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    throw new Error('Owner email must be a valid email address.');
  }

  const purposeSummary = input.draft.purposeSummary.trim().slice(0, 2000);
  const linkedObligationIds = dedupeIds(input.draft.linkedObligationIds);
  const linkedReviewIds = dedupeIds(input.draft.linkedReviewIds);

  if (input.isDemo) {
    const nowIso = new Date().toISOString();
    return {
      id: makeClientSystemId(),
      orgId: input.orgId ?? 'demo-org',
      assessmentId: input.assessmentId,
      name,
      vendor,
      modelOrPlatform,
      deploymentStatus: input.draft.deploymentStatus,
      riskTier: input.draft.riskTier,
      ownerName,
      ownerEmail,
      dataClassification: input.draft.dataClassification,
      usesAdmApp17: input.draft.usesAdmApp17,
      purposeSummary,
      linkedObligationIds,
      linkedReviewIds,
      lastReviewedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const endpoint = `/api/workspaces/assessments/${encodeURIComponent(input.assessmentId)}/systems`;
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      vendor,
      modelOrPlatform,
      deploymentStatus: input.draft.deploymentStatus,
      riskTier: input.draft.riskTier,
      ownerName,
      ownerEmail,
      dataClassification: input.draft.dataClassification,
      usesAdmApp17: input.draft.usesAdmApp17,
      purposeSummary,
      linkedObligationIds,
      linkedReviewIds,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    system?: AiSystemRecord;
    error?: string;
  };
  if (!response.ok || !payload.system) {
    throw new Error(payload.error ?? 'Unable to register AI system.');
  }
  return payload.system;
}

export async function updateAiSystemStatusAction(
  input: UpdateAiSystemStatusActionInput,
): Promise<AiSystemRecord> {
  if (!input.canMutate) {
    throw new Error('This assessment is read-only. Updating AI systems is disabled.');
  }

  if (input.isDemo) {
    return {
      ...input.system,
      deploymentStatus: input.deploymentStatus,
      updatedAt: new Date().toISOString(),
    };
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const endpoint = `/api/workspaces/assessments/${encodeURIComponent(input.assessmentId)}/systems/${encodeURIComponent(input.system.id)}`;
  const response = await fetchFn(endpoint, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deploymentStatus: input.deploymentStatus,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    system?: AiSystemRecord;
    error?: string;
  };
  if (!response.ok || !payload.system) {
    throw new Error(payload.error ?? 'Unable to update AI system status.');
  }
  return payload.system;
}

export async function deleteAiSystemAction(
  input: DeleteAiSystemActionInput,
): Promise<void> {
  if (!input.canDelete) {
    throw new Error('Auditor or owner role is required to delete AI systems.');
  }

  if (input.isDemo) {
    return;
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const endpoint = `/api/workspaces/assessments/${encodeURIComponent(input.assessmentId)}/systems/${encodeURIComponent(input.systemId)}`;
  const response = await fetchFn(endpoint, {
    method: 'DELETE',
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error ?? 'Unable to delete AI system.');
  }
}

function renderRiskIcon(riskTier: AiSystemRiskTier) {
  if (riskTier === 'critical') {
    return <IconAlertOctagon size={12} />;
  }
  if (riskTier === 'high') {
    return <IconAlertTriangle size={12} />;
  }
  return null;
}

export interface AiSystemCardProps {
  system: AiSystemRecord;
  driftImpact: AiSystemDriftImpact | null;
  obligationsById: ReadonlyMap<
    string,
    { id: string; policyId: string; policyTitle: string; action: string }
  >;
  reviewsById: ReadonlyMap<string, { id: string; documentName: string }>;
  canMutate: boolean;
  canDelete: boolean;
  isBusy: boolean;
  errorMessage?: string;
  onJumpToObligation?: (obligationId: string) => void;
  onJumpToReview?: (reviewId: string) => void;
  onQuickStatusChange: (system: AiSystemRecord, status: AiSystemDeploymentStatus) => void;
  onDelete: (system: AiSystemRecord) => void;
}

export function AiSystemCard({
  system,
  driftImpact,
  obligationsById,
  reviewsById,
  canMutate,
  canDelete,
  isBusy,
  errorMessage,
  onJumpToObligation,
  onJumpToReview,
  onQuickStatusChange,
  onDelete,
}: AiSystemCardProps) {
  const hasDrift = Boolean(driftImpact && driftImpact.openDriftCount > 0);
  const primaryDriftObligationId = driftImpact?.impactedObligationIds[0] ?? null;

  return (
    <article
      className={`system-card system-card--risk-${system.riskTier}`}
      data-system-id={system.id}
    >
      <header className="system-card-head">
        <div className="system-card-badges">
          <span className={`system-pill system-pill--risk-${system.riskTier}`}>
            {renderRiskIcon(system.riskTier)}
            <span>{RISK_TIER_LABELS[system.riskTier]}</span>
          </span>
          <span className={`system-pill system-pill--status-${system.deploymentStatus}`}>
            {DEPLOYMENT_STATUS_LABELS[system.deploymentStatus]}
          </span>
          <span
            className={
              system.dataClassification === 'court_restricted'
                ? 'system-pill system-pill--classification-court'
                : 'system-pill system-pill--classification'
            }
          >
            {DATA_CLASSIFICATION_LABELS[system.dataClassification]}
          </span>
          {system.usesAdmApp17 ? (
            <span
              className="system-pill system-pill--adm"
              title="Flagged for Privacy Act APP 1.7 automated decision-making disclosure review"
            >
              <IconShield size={12} />
              <span>APP 1.7 ADM</span>
            </span>
          ) : null}
        </div>
        <h3 className="system-card-title">{system.name}</h3>
        <p className="system-card-vendor">
          {system.vendor} · {system.modelOrPlatform}
        </p>
      </header>

      {system.purposeSummary ? (
        <p className="system-card-purpose">{system.purposeSummary}</p>
      ) : null}

      <dl className="system-meta-grid">
        <div className="system-meta-item">
          <dt>System owner</dt>
          <dd>
            {system.ownerName}
            {system.ownerEmail ? ` (${system.ownerEmail})` : ''}
          </dd>
        </div>
        <div className="system-meta-item">
          <dt>Last governance review</dt>
          <dd className="tabular">
            {system.lastReviewedAt ? formatAuditDate(system.lastReviewedAt) : 'Not yet recorded'}
          </dd>
        </div>
      </dl>

      {hasDrift && driftImpact ? (
        <div
          className="system-drift-strip"
          role="region"
          aria-label={`Regulatory drift impact for ${system.name}`}
        >
          <div className="system-drift-head">
            <IconAlertOctagon size={14} />
            <span>
              Regulatory drift impact ({driftImpact.openDriftCount} open source change
              {driftImpact.openDriftCount === 1 ? '' : 's'})
            </span>
          </div>
          {driftImpact.impactedPolicyTitles.length > 0 ? (
            <p className="system-drift-policies">
              Impacted instruments: {driftImpact.impactedPolicyTitles.join(' · ')}
            </p>
          ) : null}
          {primaryDriftObligationId && onJumpToObligation ? (
            <div className="system-drift-actions">
              <button
                type="button"
                className="system-drift-jump-btn"
                data-drift-jump-obligation={primaryDriftObligationId}
                onClick={() => onJumpToObligation(primaryDriftObligationId)}
              >
                <span>Inspect impacted obligation</span>
                <IconArrowRight size={13} />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {system.linkedObligationIds.length > 0 || system.linkedReviewIds.length > 0 ? (
        <div className="system-links-block">
          {system.linkedObligationIds.length > 0 ? (
            <div className="system-links-group">
              <span className="system-links-label">
                Linked obligations ({system.linkedObligationIds.length})
              </span>
              <div className="system-chips">
                {system.linkedObligationIds.map((obligationId) => {
                  const obligation = obligationsById.get(obligationId);
                  const chipLabel = obligation
                    ? `${obligation.policyTitle}: ${obligation.action}`
                    : obligationId;
                  return onJumpToObligation ? (
                    <button
                      key={obligationId}
                      type="button"
                      className="system-link-chip"
                      onClick={() => onJumpToObligation(obligationId)}
                    >
                      <span>{chipLabel}</span>
                      <IconArrowRight size={12} />
                    </button>
                  ) : (
                    <span key={obligationId} className="system-link-chip">
                      {chipLabel}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}

          {system.linkedReviewIds.length > 0 ? (
            <div className="system-links-group">
              <span className="system-links-label">
                Linked document reviews ({system.linkedReviewIds.length})
              </span>
              <div className="system-chips">
                {system.linkedReviewIds.map((reviewId) => {
                  const review = reviewsById.get(reviewId);
                  const chipLabel = review ? review.documentName : reviewId;
                  return onJumpToReview ? (
                    <button
                      key={reviewId}
                      type="button"
                      className="system-link-chip"
                      onClick={() => onJumpToReview(reviewId)}
                    >
                      <IconFileText size={12} />
                      <span>{chipLabel}</span>
                    </button>
                  ) : (
                    <span key={reviewId} className="system-link-chip">
                      <IconFileText size={12} />
                      <span>{chipLabel}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {errorMessage ? (
        <p className="systems-error" role="alert">
          {errorMessage}
        </p>
      ) : null}

      <footer className="system-card-foot">
        <span className="systems-meta-note tabular">
          Updated {formatAuditDate(system.updatedAt)}
        </span>
        {canMutate || canDelete ? (
          <div className="system-card-actions">
            {canMutate && system.deploymentStatus !== 'production' ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isBusy}
                onClick={() => onQuickStatusChange(system, 'production')}
              >
                <span>Move to production</span>
              </button>
            ) : null}
            {canMutate && system.deploymentStatus !== 'retired' ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isBusy}
                onClick={() => onQuickStatusChange(system, 'retired')}
              >
                <span>Retire</span>
              </button>
            ) : null}
            {canDelete ? (
              <button
                type="button"
                className="system-delete-btn"
                disabled={isBusy}
                onClick={() => onDelete(system)}
              >
                <IconTrash size={13} />
                <span>Delete</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </footer>
    </article>
  );
}

export function AiSystemsTab({
  assessmentId,
  isDemo,
  isArchived,
  actorRole,
  initialSystems,
  driftImpactsBySystemId,
  availableObligations,
  availableReviews,
  onJumpToObligation,
  onJumpToReview,
  onSystemsChange,
}: AiSystemsTabProps) {
  const [systems, setSystems] = useState<AiSystemRecord[]>(() => [...initialSystems]);
  const [filters, setFilters] = useState<AiSystemsFilterState>(DEFAULT_AI_SYSTEMS_FILTER_STATE);
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<CreateAiSystemDraft>(EMPTY_DRAFT);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busySystemId, setBusySystemId] = useState<string | null>(null);
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const canMutate = canMutateAiSystems(actorRole, isArchived);
  const canDelete = canDeleteAiSystems(actorRole, isArchived);

  useEffect(() => {
    setSystems([...initialSystems]);
  }, [initialSystems]);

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

  const kpis = useMemo(
    () => computeAiSystemsKpis(systems, driftImpactsBySystemId),
    [systems, driftImpactsBySystemId],
  );

  const visibleSystems = useMemo(
    () => filterAiSystems(systems, filters, driftImpactsBySystemId),
    [systems, filters, driftImpactsBySystemId],
  );

  const obligationsById = useMemo(
    () => new Map(availableObligations.map((item) => [item.id, item])),
    [availableObligations],
  );

  const reviewsById = useMemo(
    () => new Map(availableReviews.map((item) => [item.id, item])),
    [availableReviews],
  );

  const hasActiveFilters =
    filters.search.trim().length > 0 ||
    filters.riskTier !== 'all' ||
    filters.deploymentStatus !== 'all' ||
    filters.admOnly ||
    filters.driftOnly;

  function updateSystemsList(nextSystems: AiSystemRecord[]) {
    setSystems(nextSystems);
    onSystemsChange?.(nextSystems);
  }

  function toggleLinkedObligation(obligationId: string) {
    setDraft((prev) => {
      const exists = prev.linkedObligationIds.includes(obligationId);
      return {
        ...prev,
        linkedObligationIds: exists
          ? prev.linkedObligationIds.filter((id) => id !== obligationId)
          : [...prev.linkedObligationIds, obligationId],
      };
    });
  }

  function toggleLinkedReview(reviewId: string) {
    setDraft((prev) => {
      const exists = prev.linkedReviewIds.includes(reviewId);
      return {
        ...prev,
        linkedReviewIds: exists
          ? prev.linkedReviewIds.filter((id) => id !== reviewId)
          : [...prev.linkedReviewIds, reviewId],
      };
    });
  }

  async function handleCreateSystem(event: FormEvent) {
    event.preventDefault();
    if (!canMutate || submitting) return;

    setSubmitting(true);
    setFormError(null);

    try {
      const created = await createAiSystemAction({
        assessmentId,
        isDemo,
        canMutate,
        draft,
        orgId: systems[0]?.orgId,
      });
      updateSystemsList([created, ...systems]);
      setDraft(EMPTY_DRAFT);
      setFormOpen(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to register AI system.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickStatusChange(
    system: AiSystemRecord,
    deploymentStatus: AiSystemDeploymentStatus,
  ) {
    if (!canMutate || busySystemId) return;

    setBusySystemId(system.id);
    setCardErrors((prev) => {
      const next = { ...prev };
      delete next[system.id];
      return next;
    });

    try {
      const updated = await updateAiSystemStatusAction({
        assessmentId,
        isDemo,
        canMutate,
        system,
        deploymentStatus,
      });
      updateSystemsList(systems.map((item) => (item.id === updated.id ? updated : item)));
    } catch (error) {
      setCardErrors((prev) => ({
        ...prev,
        [system.id]:
          error instanceof Error ? error.message : 'Unable to update AI system status.',
      }));
    } finally {
      setBusySystemId(null);
    }
  }

  async function handleDeleteSystem(system: AiSystemRecord) {
    if (!canDelete || busySystemId) return;

    setBusySystemId(system.id);
    setCardErrors((prev) => {
      const next = { ...prev };
      delete next[system.id];
      return next;
    });

    try {
      await deleteAiSystemAction({
        assessmentId,
        isDemo,
        canDelete,
        systemId: system.id,
      });
      updateSystemsList(systems.filter((item) => item.id !== system.id));
    } catch (error) {
      setCardErrors((prev) => ({
        ...prev,
        [system.id]: error instanceof Error ? error.message : 'Unable to delete AI system.',
      }));
    } finally {
      setBusySystemId(null);
    }
  }

  return (
    <div className="systems-stack">
      {!canMutate ? (
        <div
          className="systems-readonly-banner"
          role="status"
          aria-label="Read-only AI system inventory notice"
        >
          <IconLock size={16} />
          <p>
            {isArchived
              ? 'This assessment is archived and read-only. AI system registration, status changes, and deletions are disabled until an auditor or owner reactivates it.'
              : 'Read-only view. Contributor role or higher is required to register or update AI systems; auditor or owner role is required to delete entries.'}
          </p>
        </div>
      ) : null}

      <div className="systems-header">
        <div className="systems-header-copy">
          <div className="audit-feature-heading">
            <AuditFeatureIcon kind="ai-systems" />
            <div>
              <p className="page-eyebrow">AI system &amp; vendor inventory</p>
              <h2 className="section-title">Human-owned AI register &amp; regulatory drift map</h2>
            </div>
          </div>
          <p className="systems-meta-note">
            Track deployed and planned AI systems, APP 1.7 automated decision-making exposure, and
            live primary-source regulatory drift across linked obligations.
          </p>
        </div>
        {canMutate ? (
          <div className="systems-header-actions">
            <button
              type="button"
              className={formOpen ? 'btn btn-secondary btn-sm' : 'btn btn-sm'}
              aria-expanded={formOpen}
              aria-controls="register-ai-system-panel"
              onClick={() => {
                setFormOpen((prev) => !prev);
                setFormError(null);
              }}
            >
              {formOpen ? <IconX size={14} /> : <IconPlus size={14} />}
              <span>{formOpen ? 'Close form' : 'Register AI system'}</span>
            </button>
          </div>
        ) : null}
      </div>

      <div
        className="systems-kpi-strip"
        role="region"
        aria-label="AI system inventory summary metrics"
      >
        <div className="systems-kpi-cell" data-kpi="total">
          <span className="systems-kpi-label">Total AI systems</span>
          <span className="systems-kpi-value">{kpis.total}</span>
          <span className="systems-kpi-sub">Registered in inventory</span>
        </div>
        <div className="systems-kpi-cell" data-kpi="production">
          <span className="systems-kpi-label">In production</span>
          <span className="systems-kpi-value systems-kpi-value--production">
            {kpis.inProduction}
          </span>
          <span className="systems-kpi-sub">Active operational use</span>
        </div>
        <div className="systems-kpi-cell" data-kpi="adm">
          <span className="systems-kpi-label">APP 1.7 ADM systems</span>
          <span className="systems-kpi-value systems-kpi-value--adm">{kpis.admCount}</span>
          <span className="systems-kpi-sub">Privacy Act disclosure flag</span>
        </div>
        <div className="systems-kpi-cell" data-kpi="drift">
          <span className="systems-kpi-label">Drift-impacted systems</span>
          <span
            className={
              kpis.driftImpactedCount > 0
                ? 'systems-kpi-value systems-kpi-value--drift'
                : 'systems-kpi-value'
            }
          >
            {kpis.driftImpactedCount}
          </span>
          <span className="systems-kpi-sub">Open primary-source changes</span>
        </div>
      </div>

      {canMutate && formOpen ? (
        <section
          id="register-ai-system-panel"
          className="systems-form-panel"
          aria-label="Register AI system"
        >
          <div className="systems-form-head">
            <div className="systems-header-copy">
              <p className="page-eyebrow">New inventory record</p>
              <h3 className="section-title">Register an AI system or vendor tool</h3>
            </div>
          </div>

          <form className="systems-form" onSubmit={handleCreateSystem}>
            <div className="systems-form-grid systems-form-grid--three">
              <label className="field">
                <span className="label">System name</span>
                <input
                  className="input"
                  type="text"
                  name="systemName"
                  required
                  maxLength={160}
                  value={draft.name}
                  onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
                  placeholder="Claims Eligibility Triage Model"
                  disabled={submitting}
                />
              </label>

              <label className="field">
                <span className="label">Vendor</span>
                <input
                  className="input"
                  type="text"
                  name="systemVendor"
                  required
                  maxLength={120}
                  value={draft.vendor}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, vendor: event.target.value }))
                  }
                  placeholder="Anthropic / OpenAI / Internal"
                  disabled={submitting}
                />
              </label>

              <label className="field">
                <span className="label">Model or platform</span>
                <input
                  className="input"
                  type="text"
                  name="systemModelOrPlatform"
                  required
                  maxLength={120}
                  value={draft.modelOrPlatform}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, modelOrPlatform: event.target.value }))
                  }
                  placeholder="Claude Enterprise / Azure OpenAI"
                  disabled={submitting}
                />
              </label>
            </div>

            <div className="systems-form-grid systems-form-grid--three">
              <label className="field">
                <span className="label">Deployment status</span>
                <select
                  className="select"
                  name="systemDeploymentStatus"
                  value={draft.deploymentStatus}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      deploymentStatus: event.target.value as AiSystemDeploymentStatus,
                    }))
                  }
                  disabled={submitting}
                >
                  {AI_SYSTEM_DEPLOYMENT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {DEPLOYMENT_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="label">Risk tier</span>
                <select
                  className="select"
                  name="systemRiskTier"
                  value={draft.riskTier}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      riskTier: event.target.value as AiSystemRiskTier,
                    }))
                  }
                  disabled={submitting}
                >
                  {AI_SYSTEM_RISK_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {RISK_TIER_LABELS[tier]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="label">Data classification</span>
                <select
                  className="select"
                  name="systemDataClassification"
                  value={draft.dataClassification}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      dataClassification: event.target.value as AiSystemDataClassification,
                    }))
                  }
                  disabled={submitting}
                >
                  {AI_SYSTEM_DATA_CLASSIFICATIONS.map((classification) => (
                    <option key={classification} value={classification}>
                      {DATA_CLASSIFICATION_LABELS[classification]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="systems-form-grid">
              <label className="field">
                <span className="label">Owner name</span>
                <input
                  className="input"
                  type="text"
                  name="systemOwnerName"
                  required
                  maxLength={120}
                  value={draft.ownerName}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, ownerName: event.target.value }))
                  }
                  placeholder="Head of Risk & Governance"
                  disabled={submitting}
                />
              </label>

              <label className="field">
                <span className="label">Owner email</span>
                <input
                  className="input"
                  type="email"
                  name="systemOwnerEmail"
                  maxLength={200}
                  value={draft.ownerEmail}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, ownerEmail: event.target.value }))
                  }
                  placeholder="governance@example.com.au"
                  disabled={submitting}
                />
              </label>
            </div>

            <label className="systems-adm-toggle-box">
              <input
                type="checkbox"
                name="systemUsesAdmApp17"
                checked={draft.usesAdmApp17}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, usesAdmApp17: event.target.checked }))
                }
                disabled={submitting}
              />
              <span className="systems-adm-toggle-copy">
                <span className="systems-adm-toggle-title">
                  APP 1.7 Automated Decision-Making (ADM) flag
                </span>
                <span className="systems-adm-toggle-desc">
                  Mark if this system uses personal information to substantially and directly make
                  or inform decisions that could reasonably be expected to significantly affect the
                  rights or interests of an individual.
                </span>
              </span>
            </label>

            <label className="field">
              <span className="label">Purpose summary</span>
              <textarea
                className="textarea"
                name="systemPurposeSummary"
                maxLength={2000}
                value={draft.purposeSummary}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, purposeSummary: event.target.value }))
                }
                placeholder="Describe business workflow, human oversight controls, and affected stakeholders..."
                disabled={submitting}
              />
            </label>

            <div className="systems-link-pickers">
              <fieldset className="systems-checklist-fieldset">
                <legend className="systems-checklist-legend">
                  <span>Link scoped obligations</span>
                  <span className="systems-checklist-count">
                    {draft.linkedObligationIds.length} selected
                  </span>
                </legend>
                {availableObligations.length === 0 ? (
                  <p className="systems-meta-note">No scoped obligations available to link.</p>
                ) : (
                  <div className="systems-checklist-scroll">
                    {availableObligations.map((obligation) => (
                      <label key={obligation.id} className="systems-checklist-item">
                        <input
                          type="checkbox"
                          checked={draft.linkedObligationIds.includes(obligation.id)}
                          onChange={() => toggleLinkedObligation(obligation.id)}
                          disabled={submitting}
                        />
                        <span className="systems-checklist-text">
                          <span className="systems-checklist-primary">
                            {obligation.policyTitle}
                          </span>
                          <span className="systems-checklist-secondary">{obligation.action}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>

              <fieldset className="systems-checklist-fieldset">
                <legend className="systems-checklist-legend">
                  <span>Link document reviews</span>
                  <span className="systems-checklist-count">
                    {draft.linkedReviewIds.length} selected
                  </span>
                </legend>
                {availableReviews.length === 0 ? (
                  <p className="systems-meta-note">No document reviews available to link.</p>
                ) : (
                  <div className="systems-checklist-scroll">
                    {availableReviews.map((review) => (
                      <label key={review.id} className="systems-checklist-item">
                        <input
                          type="checkbox"
                          checked={draft.linkedReviewIds.includes(review.id)}
                          onChange={() => toggleLinkedReview(review.id)}
                          disabled={submitting}
                        />
                        <span className="systems-checklist-text">
                          <span className="systems-checklist-primary">{review.documentName}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            </div>

            {formError ? (
              <p className="systems-error" role="alert">
                {formError}
              </p>
            ) : null}

            <div className="systems-form-foot">
              <span className="systems-meta-note">
                {isDemo
                  ? 'Demo mode saves new AI systems and status changes in browser session state only.'
                  : 'New systems persist to this assessment and automatically compute regulatory drift impact.'}
              </span>
              <div className="systems-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={submitting}
                  onClick={() => {
                    setFormOpen(false);
                    setFormError(null);
                  }}
                >
                  <span>Cancel</span>
                </button>
                <button type="submit" className="btn btn-sm" disabled={submitting}>
                  <span>{submitting ? 'Registering…' : 'Save AI system'}</span>
                </button>
              </div>
            </div>
          </form>
        </section>
      ) : null}

      <div className="systems-filter-bar" role="region" aria-label="Filter AI systems">
        <div className="systems-filter-controls">
          <div className="systems-search-wrap">
            <IconSearch size={15} className="systems-search-icon" />
            <input
              ref={searchInputRef}
              type="search"
              className="input systems-search-input"
              value={filters.search}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, search: event.target.value }))
              }
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  if (filters.search !== '') {
                    setFilters((prev) => ({ ...prev, search: '' }));
                  } else {
                    event.currentTarget.blur();
                  }
                }
              }}
              placeholder="Search name, vendor, model, or owner…"
              aria-label="Search AI systems"
            />
            {filters.search !== '' ? (
              <button
                type="button"
                className="systems-search-clear"
                aria-label="Clear AI systems search"
                onClick={() => {
                  setFilters((prev) => ({ ...prev, search: '' }));
                  searchInputRef.current?.focus();
                }}
              >
                <IconX size={14} />
              </button>
            ) : (
              <span className="systems-search-kbd" aria-hidden="true">
                /
              </span>
            )}
          </div>

          <select
            className="select"
            aria-label="Filter by risk tier"
            value={filters.riskTier}
            onChange={(event) =>
              setFilters((prev) => ({
                ...prev,
                riskTier: event.target.value as 'all' | AiSystemRiskTier,
              }))
            }
          >
            <option value="all">All risk tiers</option>
            {AI_SYSTEM_RISK_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {RISK_TIER_LABELS[tier]}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by deployment status"
            value={filters.deploymentStatus}
            onChange={(event) =>
              setFilters((prev) => ({
                ...prev,
                deploymentStatus: event.target.value as 'all' | AiSystemDeploymentStatus,
              }))
            }
          >
            <option value="all">All deployment statuses</option>
            {AI_SYSTEM_DEPLOYMENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {DEPLOYMENT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>

        <div className="systems-filter-toggles-row">
          <div className="systems-filter-toggles" role="group" aria-label="Quick inventory filters">
            <button
              type="button"
              className="systems-toggle-pill"
              aria-pressed={filters.admOnly}
              onClick={() => setFilters((prev) => ({ ...prev, admOnly: !prev.admOnly }))}
            >
              <IconShield size={13} />
              <span>APP 1.7 ADM only</span>
              <span className="systems-toggle-count">{kpis.admCount}</span>
            </button>

            <button
              type="button"
              className="systems-toggle-pill"
              aria-pressed={filters.driftOnly}
              onClick={() => setFilters((prev) => ({ ...prev, driftOnly: !prev.driftOnly }))}
            >
              <IconAlertOctagon size={13} />
              <span>Drift impacted only</span>
              <span className="systems-toggle-count">{kpis.driftImpactedCount}</span>
            </button>
          </div>

          <div className="systems-filter-summary">
            <span className="systems-meta-note tabular" aria-live="polite">
              Showing {visibleSystems.length} of {systems.length} AI system
              {systems.length === 1 ? '' : 's'}
            </span>
            {hasActiveFilters ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setFilters(DEFAULT_AI_SYSTEMS_FILTER_STATE)}
              >
                <span>Clear filters</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {systems.length === 0 ? (
        <div className="systems-empty-state" role="region" aria-label="Empty AI system inventory">
          <IconShield size={24} />
          <h3 className="section-title">No AI systems registered yet</h3>
          <p>
            Register deployed or planned AI systems, vendor models, and APP 1.7 automated
            decision-making workflows to track linked obligations and primary-source drift impact.
          </p>
          {canMutate ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setFormOpen(true)}
            >
              <IconPlus size={14} />
              <span>Register AI system</span>
            </button>
          ) : null}
        </div>
      ) : visibleSystems.length === 0 ? (
        <div className="systems-empty-state" role="region" aria-label="No matching AI systems">
          <IconSearch size={22} />
          <h3 className="section-title">No AI systems match the active filters</h3>
          <p>Adjust your search query, risk tier, deployment status, or toggle filters above.</p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setFilters(DEFAULT_AI_SYSTEMS_FILTER_STATE)}
          >
            <span>Clear filters</span>
          </button>
        </div>
      ) : (
        <div className="systems-grid" aria-label="Registered AI systems">
          {visibleSystems.map((system) => (
            <AiSystemCard
              key={system.id}
              system={system}
              driftImpact={driftImpactsBySystemId[system.id] ?? null}
              obligationsById={obligationsById}
              reviewsById={reviewsById}
              canMutate={canMutate}
              canDelete={canDelete}
              isBusy={busySystemId === system.id}
              errorMessage={cardErrors[system.id]}
              onJumpToObligation={onJumpToObligation}
              onJumpToReview={onJumpToReview}
              onQuickStatusChange={(target, status) => void handleQuickStatusChange(target, status)}
              onDelete={(target) => void handleDeleteSystem(target)}
            />
          ))}
        </div>
      )}

      <p className="systems-boundary-note">
        AI system inventory records human-owned governance metadata, Privacy Act APP 1.7 automated
        decision-making disclosure flags, and primary-source regulatory drift links. It does not
        provide legal advice or automated legal determinations.
      </p>
    </div>
  );
}
