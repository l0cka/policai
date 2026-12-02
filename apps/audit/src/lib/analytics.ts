import type { AuditCatalogPolicy, AuditObligation, AuditRuleScope } from './catalog';
import {
  getAudienceLabel,
  getJurisdictionLabel,
  getJurisdictionOrder,
  getLegalForceLabel,
  getLegalForceOrder,
  getModalityLabel,
  getModalityOrder,
  getPriorityLabel,
  getPriorityOrder,
  getThemeLabel,
  JURISDICTIONS,
  type RemediationPriority,
} from './taxonomy';
import {
  isInstrumentObligationId,
  makeInstrumentObligationId,
  type DriftEventRecord,
  type ObligationResponseRecord,
  type ReadinessStatus,
} from './workspace';

export interface TrackerRow {
  key: string;
  obligationId: string;
  policyId: string;
  isInstrumentLevel: boolean;
  policy: AuditCatalogPolicy;
  ruleScope: AuditRuleScope | null;
  obligation: AuditObligation | null;
  response: ObligationResponseRecord | null;
  activeDriftEvent: DriftEventRecord | null;
  jurisdiction: string;
  legalForce: string;
  modality: string;
  themes: string[];
  actor: string;
  action: string;
  quote: string;
  locator: string;
  sourceUrl: string;
  sourceContentHash: string;
  conditions: string[];
  exceptions: string[];
  topics: string[];
  readinessStatus: ReadinessStatus;
  priority: RemediationPriority;
  controlRef: string | null;
  ownerName: string | null;
  dueDate: string | null;
  remediationPlan: string;
  controlNotes: string;
  isOverdue: boolean;
}

export interface JurisdictionStat {
  jurisdiction: string;
  label: string;
  policyCount: number;
  obligationCount: number;
  total: number;
  evidenceRecorded: number;
  gapIdentified: number;
  driftReviewRequired: number;
  notApplicable: number;
  notAssessed: number;
  assessedCount: number;
  unacknowledgedDrifts: number;
}

export interface FacetBreakdown {
  key: string;
  label: string;
  total: number;
  evidenceRecorded: number;
  gapIdentified: number;
  driftReviewRequired: number;
  notApplicable: number;
  notAssessed: number;
}

export interface DashboardMetrics {
  totalPolicies: number;
  totalObligations: number;
  totalInstrumentFallbacks: number;
  total: number;
  evidenceRecorded: number;
  gapIdentified: number;
  driftReviewRequired: number;
  notApplicable: number;
  notAssessed: number;
  assessedCount: number;
  assessedPercent: number;
  openGapsCount: number;
  actionRequiredCount: number;
  overdueGapsCount: number;
  dueWithin30DaysCount: number;
  unassignedGapsCount: number;
  criticalHighGapsCount: number;
  unacknowledgedDriftsCount: number;
  byJurisdiction: Record<string, JurisdictionStat>;
  jurisdictionBreakdown: FacetBreakdown[];
  byLegalForce: FacetBreakdown[];
  byTheme: FacetBreakdown[];
  byModality: FacetBreakdown[];
  byPriority: FacetBreakdown[];
}

export interface BuildTrackerRowsInput {
  policies: readonly AuditCatalogPolicy[];
  ruleScopes: readonly AuditRuleScope[] | Readonly<Record<string, AuditRuleScope>>;
  obligations: readonly AuditObligation[];
  responses?: readonly ObligationResponseRecord[];
  driftEvents?: readonly DriftEventRecord[];
  selectedPolicyIds?: readonly string[];
  todayDate?: string;
}

export interface ComputeMetricsOptions {
  policies?: readonly AuditCatalogPolicy[];
  driftEvents?: readonly DriftEventRecord[];
  todayDate?: string;
}

function normalizeScopeMap(
  ruleScopes: readonly AuditRuleScope[] | Readonly<Record<string, AuditRuleScope>>,
): Map<string, AuditRuleScope> {
  if (Array.isArray(ruleScopes)) {
    return new Map(ruleScopes.map((scope) => [scope.policyId, scope]));
  }
  return new Map(Object.entries(ruleScopes));
}

export function addDaysIso(dateIso: string, days: number): string {
  const base = new Date(`${dateIso}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function isOpenGapRow(row: Pick<TrackerRow, 'readinessStatus'>): boolean {
  return (
    row.readinessStatus === 'gap_identified' ||
    row.readinessStatus === 'drift_review_required'
  );
}

export function isDueWithinDays(
  dueDate: string | null,
  days: number,
  todayDate: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (!dueDate) return false;
  const horizon = addDaysIso(todayDate, days);
  return dueDate >= todayDate && dueDate <= horizon;
}

function isRowOverdue(
  readinessStatus: ReadinessStatus,
  dueDate: string | null,
  todayDate: string,
): boolean {
  if (!dueDate) return false;
  if (readinessStatus === 'evidence_recorded' || readinessStatus === 'not_applicable_documented') {
    return false;
  }
  return dueDate < todayDate;
}

function buildRow(input: {
  policy: AuditCatalogPolicy;
  ruleScope: AuditRuleScope | null;
  obligation: AuditObligation | null;
  response: ObligationResponseRecord | null;
  activeDriftEvent: DriftEventRecord | null;
  obligationId: string;
  todayDate: string;
}): TrackerRow {
  const { policy, ruleScope, obligation, response, activeDriftEvent, obligationId, todayDate } =
    input;
  const isInstrumentLevel = !obligation || isInstrumentObligationId(obligationId);
  const readinessStatus: ReadinessStatus = response?.readinessStatus ?? 'not_assessed';
  const dueDate = response?.dueDate ?? null;
  const legalForce =
    ruleScope && ruleScope.kind === 'rule' && ruleScope.legalForce
      ? ruleScope.legalForce
      : 'unscoped';
  const fallbackActor =
    ruleScope && ruleScope.kind === 'rule' && ruleScope.appliesTo?.length
      ? ruleScope.appliesTo.map(getAudienceLabel).join(', ')
      : policy.type.replace(/_/g, ' ');
  const fallbackQuote =
    ruleScope && ruleScope.kind === 'rule' && ruleScope.scope?.quote
      ? ruleScope.scope.quote
      : ruleScope?.note ?? '';
  const fallbackLocator =
    ruleScope && ruleScope.kind === 'rule' && ruleScope.scope?.pinpoint
      ? ruleScope.scope.pinpoint
      : 'Instrument scope';
  const fallbackAction =
    ruleScope && ruleScope.kind === 'rule' && ruleScope.scope?.quote
      ? `Assess instrument-level readiness for ${policy.title}`
      : `Review ${policy.title} scope and applicability`;

  return {
    key: response?.id ?? obligationId,
    obligationId,
    policyId: policy.id,
    isInstrumentLevel,
    policy,
    ruleScope,
    obligation,
    response,
    activeDriftEvent,
    jurisdiction: policy.jurisdiction,
    legalForce,
    modality: obligation?.modality ?? '',
    themes: policy.themes ?? [],
    actor: obligation?.actor ?? fallbackActor,
    action: obligation?.action ?? fallbackAction,
    quote: obligation?.source.quote ?? fallbackQuote,
    locator: obligation?.source.locator ?? fallbackLocator,
    sourceUrl:
      obligation?.source.url ??
      (ruleScope && ruleScope.kind === 'rule' ? ruleScope.scope?.url : undefined) ??
      policy.sourceUrl,
    sourceContentHash:
      response?.pinnedSourceContentHash ??
      obligation?.source.contentHash ??
      policy.sourceContentHash,
    conditions: obligation?.conditions ?? [],
    exceptions: obligation?.exceptions ?? [],
    topics: obligation?.topics ?? [],
    readinessStatus,
    priority: response?.priority ?? 'medium',
    controlRef: response?.controlRef ?? null,
    ownerName: response?.ownerName ?? null,
    dueDate,
    remediationPlan: response?.remediationPlan ?? '',
    controlNotes: response?.controlNotes ?? '',
    isOverdue: isRowOverdue(readinessStatus, dueDate, todayDate),
  };
}

export function buildTrackerRows(input: BuildTrackerRowsInput): TrackerRow[] {
  const todayDate = input.todayDate ?? new Date().toISOString().slice(0, 10);
  const policyById = new Map(input.policies.map((policy) => [policy.id, policy]));
  const scopeByPolicyId = normalizeScopeMap(input.ruleScopes);
  const obligationById = new Map(input.obligations.map((item) => [item.id, item]));

  const activeDriftByPolicyId = new Map<string, DriftEventRecord>();
  for (const event of input.driftEvents ?? []) {
    if (event.acknowledgedAt) continue;
    const existing = activeDriftByPolicyId.get(event.policyId);
    if (!existing || event.detectedAt > existing.detectedAt) {
      activeDriftByPolicyId.set(event.policyId, event);
    }
  }

  if (input.responses !== undefined) {
    const rows: TrackerRow[] = [];
    for (const response of input.responses) {
      const policy = policyById.get(response.policyId);
      if (!policy) continue;
      const obligation = obligationById.get(response.obligationId) ?? null;
      rows.push(
        buildRow({
          policy,
          ruleScope: scopeByPolicyId.get(policy.id) ?? null,
          obligation,
          response,
          activeDriftEvent: activeDriftByPolicyId.get(policy.id) ?? null,
          obligationId: response.obligationId,
          todayDate,
        }),
      );
    }
    return rows;
  }

  const allowedPolicyIds =
    input.selectedPolicyIds && input.selectedPolicyIds.length > 0
      ? new Set(input.selectedPolicyIds)
      : null;

  const scopedPolicies = allowedPolicyIds
    ? input.policies.filter((policy) => allowedPolicyIds.has(policy.id))
    : input.policies;
  const scopedPolicySet = new Set(scopedPolicies.map((policy) => policy.id));

  const rows: TrackerRow[] = [];
  const policiesWithObligations = new Set<string>();

  for (const obligation of input.obligations) {
    if (!scopedPolicySet.has(obligation.policyId)) continue;
    const policy = policyById.get(obligation.policyId);
    if (!policy) continue;
    policiesWithObligations.add(policy.id);
    rows.push(
      buildRow({
        policy,
        ruleScope: scopeByPolicyId.get(policy.id) ?? null,
        obligation,
        response: null,
        activeDriftEvent: activeDriftByPolicyId.get(policy.id) ?? null,
        obligationId: obligation.id,
        todayDate,
      }),
    );
  }

  for (const policy of scopedPolicies) {
    if (policiesWithObligations.has(policy.id)) continue;
    rows.push(
      buildRow({
        policy,
        ruleScope: scopeByPolicyId.get(policy.id) ?? null,
        obligation: null,
        response: null,
        activeDriftEvent: activeDriftByPolicyId.get(policy.id) ?? null,
        obligationId: makeInstrumentObligationId(policy.id),
        todayDate,
      }),
    );
  }

  return rows;
}

function emptyFacet(key: string, label: string): FacetBreakdown {
  return {
    key,
    label,
    total: 0,
    evidenceRecorded: 0,
    gapIdentified: 0,
    driftReviewRequired: 0,
    notApplicable: 0,
    notAssessed: 0,
  };
}

function addRowToStatusCounts(
  target: {
    total: number;
    evidenceRecorded: number;
    gapIdentified: number;
    driftReviewRequired: number;
    notApplicable: number;
    notAssessed: number;
  },
  status: ReadinessStatus,
): void {
  target.total += 1;
  switch (status) {
    case 'evidence_recorded':
      target.evidenceRecorded += 1;
      break;
    case 'gap_identified':
      target.gapIdentified += 1;
      break;
    case 'drift_review_required':
      target.driftReviewRequired += 1;
      break;
    case 'not_applicable_documented':
      target.notApplicable += 1;
      break;
    case 'not_assessed':
      target.notAssessed += 1;
      break;
  }
}

export function computeDashboardMetrics(
  rows: readonly TrackerRow[],
  options?: ComputeMetricsOptions,
): DashboardMetrics {
  const todayDate = options?.todayDate ?? new Date().toISOString().slice(0, 10);
  const byJurisdiction: Record<string, JurisdictionStat> = {};
  const policySetsByJurisdiction = new Map<string, Set<string>>();
  const policyJurisdictionMap = new Map<string, string>();

  for (const jur of JURISDICTIONS) {
    byJurisdiction[jur.key] = {
      jurisdiction: jur.key,
      label: jur.label,
      policyCount: 0,
      obligationCount: 0,
      total: 0,
      evidenceRecorded: 0,
      gapIdentified: 0,
      driftReviewRequired: 0,
      notApplicable: 0,
      notAssessed: 0,
      assessedCount: 0,
      unacknowledgedDrifts: 0,
    };
    policySetsByJurisdiction.set(jur.key, new Set());
  }

  function ensureJurisdiction(jurKey: string): JurisdictionStat {
    if (!byJurisdiction[jurKey]) {
      byJurisdiction[jurKey] = {
        jurisdiction: jurKey,
        label: getJurisdictionLabel(jurKey),
        policyCount: 0,
        obligationCount: 0,
        total: 0,
        evidenceRecorded: 0,
        gapIdentified: 0,
        driftReviewRequired: 0,
        notApplicable: 0,
        notAssessed: 0,
        assessedCount: 0,
        unacknowledgedDrifts: 0,
      };
      policySetsByJurisdiction.set(jurKey, new Set());
    }
    return byJurisdiction[jurKey];
  }

  for (const policy of options?.policies ?? []) {
    ensureJurisdiction(policy.jurisdiction);
    policySetsByJurisdiction.get(policy.jurisdiction)!.add(policy.id);
    policyJurisdictionMap.set(policy.id, policy.jurisdiction);
  }

  const legalForceMap = new Map<string, FacetBreakdown>();
  const themeMap = new Map<string, FacetBreakdown>();
  const modalityMap = new Map<string, FacetBreakdown>();
  const priorityMap = new Map<string, FacetBreakdown>();

  const distinctPolicies = new Set<string>(options?.policies?.map((p) => p.id) ?? []);
  const seenRowDriftIds = new Set<string>();

  let totalObligations = 0;
  let totalInstrumentFallbacks = 0;
  let evidenceRecorded = 0;
  let gapIdentified = 0;
  let driftReviewRequired = 0;
  let notApplicable = 0;
  let notAssessed = 0;
  let overdueGapsCount = 0;
  let dueWithin30DaysCount = 0;
  let unassignedGapsCount = 0;
  let criticalHighGapsCount = 0;

  for (const row of rows) {
    distinctPolicies.add(row.policyId);
    policyJurisdictionMap.set(row.policyId, row.jurisdiction);
    const jurStat = ensureJurisdiction(row.jurisdiction);
    policySetsByJurisdiction.get(row.jurisdiction)!.add(row.policyId);

    if (row.isInstrumentLevel) {
      totalInstrumentFallbacks += 1;
    } else {
      totalObligations += 1;
      jurStat.obligationCount += 1;
    }

    addRowToStatusCounts(jurStat, row.readinessStatus);

    switch (row.readinessStatus) {
      case 'evidence_recorded':
        evidenceRecorded += 1;
        break;
      case 'gap_identified':
        gapIdentified += 1;
        break;
      case 'drift_review_required':
        driftReviewRequired += 1;
        break;
      case 'not_applicable_documented':
        notApplicable += 1;
        break;
      case 'not_assessed':
        notAssessed += 1;
        break;
    }

    if (isOpenGapRow(row)) {
      if (row.dueDate !== null && row.dueDate < todayDate) {
        overdueGapsCount += 1;
      } else if (isDueWithinDays(row.dueDate, 30, todayDate)) {
        dueWithin30DaysCount += 1;
      }
      if (!row.ownerName || !row.ownerName.trim()) {
        unassignedGapsCount += 1;
      }
      if (row.priority === 'critical' || row.priority === 'high') {
        criticalHighGapsCount += 1;
      }
    }

    const lfKey = row.legalForce || 'unscoped';
    const lfBucket = legalForceMap.get(lfKey) ?? emptyFacet(lfKey, getLegalForceLabel(lfKey));
    addRowToStatusCounts(lfBucket, row.readinessStatus);
    legalForceMap.set(lfKey, lfBucket);

    for (const themeKey of row.themes) {
      const themeBucket = themeMap.get(themeKey) ?? emptyFacet(themeKey, getThemeLabel(themeKey));
      addRowToStatusCounts(themeBucket, row.readinessStatus);
      themeMap.set(themeKey, themeBucket);
    }

    const modKey = row.modality || 'instrument_level';
    const modBucket =
      modalityMap.get(modKey) ??
      emptyFacet(modKey, modKey === 'instrument_level' ? 'Instrument-level' : getModalityLabel(modKey));
    addRowToStatusCounts(modBucket, row.readinessStatus);
    modalityMap.set(modKey, modBucket);

    const prioKey = row.priority;
    const prioBucket = priorityMap.get(prioKey) ?? emptyFacet(prioKey, getPriorityLabel(prioKey));
    addRowToStatusCounts(prioBucket, row.readinessStatus);
    priorityMap.set(prioKey, prioBucket);

    if (!options?.driftEvents && row.activeDriftEvent && !seenRowDriftIds.has(row.activeDriftEvent.id)) {
      seenRowDriftIds.add(row.activeDriftEvent.id);
      jurStat.unacknowledgedDrifts += 1;
    }
  }

  let unacknowledgedDriftsCount = 0;
  if (options?.driftEvents) {
    for (const ev of options.driftEvents) {
      if (ev.acknowledgedAt) continue;
      unacknowledgedDriftsCount += 1;
      const jurKey = policyJurisdictionMap.get(ev.policyId);
      if (jurKey) {
        ensureJurisdiction(jurKey).unacknowledgedDrifts += 1;
      }
    }
  } else {
    unacknowledgedDriftsCount = seenRowDriftIds.size;
  }

  for (const [jurKey, stat] of Object.entries(byJurisdiction)) {
    stat.policyCount = policySetsByJurisdiction.get(jurKey)?.size ?? 0;
    stat.assessedCount = stat.evidenceRecorded + stat.gapIdentified + stat.notApplicable;
  }

  const total = rows.length;
  const assessedCount = evidenceRecorded + gapIdentified + notApplicable;
  const assessedPercent = total > 0 ? Math.round((assessedCount / total) * 100) : 0;

  const jurisdictionBreakdown: FacetBreakdown[] = Object.values(byJurisdiction)
    .filter((stat) => stat.total > 0)
    .sort((a, b) => getJurisdictionOrder(a.jurisdiction) - getJurisdictionOrder(b.jurisdiction))
    .map((stat) => ({
      key: stat.jurisdiction,
      label: stat.label,
      total: stat.total,
      evidenceRecorded: stat.evidenceRecorded,
      gapIdentified: stat.gapIdentified,
      driftReviewRequired: stat.driftReviewRequired,
      notApplicable: stat.notApplicable,
      notAssessed: stat.notAssessed,
    }));

  const byLegalForce = Array.from(legalForceMap.values()).sort(
    (a, b) => getLegalForceOrder(a.key) - getLegalForceOrder(b.key),
  );

  const byTheme = Array.from(themeMap.values()).sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.label.localeCompare(b.label);
  });

  const byModality = Array.from(modalityMap.values()).sort(
    (a, b) => getModalityOrder(a.key) - getModalityOrder(b.key),
  );

  const byPriority = Array.from(priorityMap.values()).sort(
    (a, b) => getPriorityOrder(a.key) - getPriorityOrder(b.key),
  );

  return {
    totalPolicies: distinctPolicies.size,
    totalObligations,
    totalInstrumentFallbacks,
    total,
    evidenceRecorded,
    gapIdentified,
    driftReviewRequired,
    notApplicable,
    notAssessed,
    assessedCount,
    assessedPercent,
    openGapsCount: gapIdentified,
    actionRequiredCount: gapIdentified + driftReviewRequired,
    overdueGapsCount,
    dueWithin30DaysCount,
    unassignedGapsCount,
    criticalHighGapsCount,
    unacknowledgedDriftsCount,
    byJurisdiction,
    jurisdictionBreakdown,
    byLegalForce,
    byTheme,
    byModality,
    byPriority,
  };
}

export function sortGapRows(rows: readonly TrackerRow[]): TrackerRow[] {
  return [...rows].sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;

    const prioDiff = getPriorityOrder(a.priority) - getPriorityOrder(b.priority);
    if (prioDiff !== 0) return prioDiff;

    const forceDiff = getLegalForceOrder(a.legalForce) - getLegalForceOrder(b.legalForce);
    if (forceDiff !== 0) return forceDiff;

    const titleDiff = a.policy.title.localeCompare(b.policy.title);
    if (titleDiff !== 0) return titleDiff;

    return a.obligationId.localeCompare(b.obligationId);
  });
}
