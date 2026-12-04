import type { OrgRole } from './auth';
import { AuthError, hasMinimumRole } from './auth';
import { effectiveSubscriptionPlan } from './billing';
import type { AuditCatalog, AuditPolicyChunkDiff, PackScopeParams } from './catalog';
import { selectPackScope } from './catalog';
import type { DbQuery } from './db';
import type { SubscriptionPlan } from './pricing';
import { isRemediationPriority, type RemediationPriority } from './taxonomy';
import { ConflictError, ValidationError } from './errors';

export const READINESS_STATUSES = [
  'not_assessed',
  'evidence_recorded',
  'gap_identified',
  'not_applicable_documented',
  'drift_review_required',
] as const;

export type ReadinessStatus = (typeof READINESS_STATUSES)[number];

export const ACKNOWLEDGED_DRIFT_NEXT_STATUSES = [
  'evidence_recorded',
  'gap_identified',
  'not_assessed',
  'not_applicable_documented',
] as const;

export type AcknowledgedDriftNextStatus = (typeof ACKNOWLEDGED_DRIFT_NEXT_STATUSES)[number];

export const INSTRUMENT_OBLIGATION_PREFIX = 'instrument:';

export function makeInstrumentObligationId(policyId: string): string {
  return `${INSTRUMENT_OBLIGATION_PREFIX}${policyId}`;
}

export function isInstrumentObligationId(obligationId: string): boolean {
  return obligationId.startsWith(INSTRUMENT_OBLIGATION_PREFIX);
}

export interface EvidenceLink {
  label: string;
  url: string;
}

export interface AssessmentSummary {
  id: string;
  orgId: string;
  title: string;
  matterOrSystemRef: string | null;
  audiences: string[];
  jurisdictions: string[];
  selectedPolicyIds: string[];
  catalogVersion: string;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
  counts: {
    total: number;
    evidenceRecorded: number;
    gapIdentified: number;
    notApplicableDocumented: number;
    driftReviewRequired: number;
    notAssessed: number;
    overdueGaps: number;
    unacknowledgedDrifts: number;
  };
}

export interface ObligationResponseRecord {
  id: string;
  orgId: string;
  assessmentId: string;
  policyId: string;
  obligationId: string;
  readinessStatus: ReadinessStatus;
  controlRef: string | null;
  priority: RemediationPriority;
  remediationPlan: string;
  ownerName: string | null;
  controlNotes: string;
  evidenceLinks: EvidenceLink[];
  dueDate: string | null;
  pinnedPolicyRevisionHash: string;
  pinnedSourceContentHash: string;
  attestedBy: string | null;
  attestedByEmail: string | null;
  attestedAt: string | null;
  updatedAt: string;
}

export interface AttestationEventRecord {
  id: string;
  responseId: string;
  obligationId: string;
  policyId: string;
  actorEmail: string | null;
  previousStatus: string | null;
  newStatus: string;
  note: string | null;
  sourceContentHash: string;
  createdAt: string;
}

export interface DriftEventRecord {
  id: string;
  policyId: string;
  previousRevisionHash: string;
  newRevisionHash: string;
  previousSourceHash: string;
  newSourceHash: string;
  affectedObligationCount: number;
  detectedAt: string;
  acknowledgedAt: string | null;
  acknowledgedByEmail: string | null;
  diffSummary?: AuditPolicyChunkDiff | null;
}

export interface AssessmentDetail {
  assessment: AssessmentSummary;
  catalog: AuditCatalog;
  responses: ObligationResponseRecord[];
  attestations: AttestationEventRecord[];
  driftEvents: DriftEventRecord[];
}

export interface AssessmentMetaRecord {
  id: string;
  title: string;
  matterOrSystemRef: string | null;
  status: 'active' | 'archived';
  updatedAt: string;
}

export const PLAN_ASSESSMENT_LIMITS: Readonly<Record<SubscriptionPlan, number | null>> = {
  free: 1,
  practitioner: 5,
  team: 25,
  enterprise: null,
};

export const AUDITOR_ONLY_STATUSES = new Set<ReadinessStatus>([
  'evidence_recorded',
  'not_applicable_documented',
]);

export function requiresAuditorForStatusTransition(
  currentStatus: ReadinessStatus,
  nextStatus: ReadinessStatus,
): boolean {
  if (nextStatus === currentStatus) return false;
  return (
    AUDITOR_ONLY_STATUSES.has(nextStatus) ||
    AUDITOR_ONLY_STATUSES.has(currentStatus) ||
    currentStatus === 'drift_review_required'
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function isReadinessStatus(value: unknown): value is ReadinessStatus {
  return (
    typeof value === 'string' &&
    (READINESS_STATUSES as readonly string[]).includes(value)
  );
}

export function isAcknowledgedDriftNextStatus(
  value: unknown,
): value is AcknowledgedDriftNextStatus {
  return (
    typeof value === 'string' &&
    (ACKNOWLEDGED_DRIFT_NEXT_STATUSES as readonly string[]).includes(value)
  );
}

export function parseEvidenceLinks(input: unknown): EvidenceLink[] {
  if (!Array.isArray(input)) return [];
  const parsed: EvidenceLink[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const rawUrl = typeof record.url === 'string' ? record.url.trim() : '';
    const rawLabel = typeof record.label === 'string' ? record.label.trim() : '';
    if (!rawUrl) continue;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      throw new ValidationError(`Invalid evidence URL: ${rawUrl}`);
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new ValidationError(`Evidence URL must use http or https: ${rawUrl}`);
    }
    parsed.push({
      label: (rawLabel || parsedUrl.hostname).slice(0, 140),
      url: parsedUrl.toString().slice(0, 1000),
    });
  }
  return parsed.slice(0, 20);
}

function validateControlRef(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 80) {
    throw new ValidationError('controlRef must be 80 characters or fewer.');
  }
  return trimmed;
}

function validatePriority(value: unknown): RemediationPriority {
  if (!isRemediationPriority(value)) {
    throw new ValidationError('priority must be one of critical, high, medium, or low.');
  }
  return value;
}

function validateRemediationPlan(value: string): string {
  if (value.length > 2000) {
    throw new ValidationError('remediationPlan must be 2000 characters or fewer.');
  }
  return value;
}

function validateDueDate(value: string | null): string | null {
  if (!value) return null;
  if (!DATE_RE.test(value)) {
    throw new ValidationError('dueDate must be formatted as YYYY-MM-DD.');
  }
  return value;
}

interface ObligationResponseDbRow {
  id: string;
  org_id: string;
  assessment_id: string;
  policy_id: string;
  obligation_id: string;
  readiness_status: ReadinessStatus;
  control_ref?: string | null;
  priority?: RemediationPriority;
  remediation_plan?: string;
  owner_name: string | null;
  control_notes: string;
  evidence_links: EvidenceLink[];
  due_date: string | null;
  pinned_policy_revision_hash: string;
  pinned_source_content_hash: string;
  attested_by: string | null;
  attested_by_email?: string | null;
  attested_at: string | null;
  updated_at: string;
}

export const ARCHIVED_ASSESSMENT_MESSAGE =
  'This assessment is archived and read-only. An auditor or owner can reactivate it to make changes.';

export function assertAssessmentWritable(status: string | null | undefined): void {
  if (status === 'archived') {
    throw new ConflictError(ARCHIVED_ASSESSMENT_MESSAGE);
  }
}

function mapResponseRow(
  item: ObligationResponseDbRow,
  fallbackAttestedByEmail: string | null = null,
): ObligationResponseRecord {
  const priority = isRemediationPriority(item.priority) ? item.priority : 'medium';
  return {
    id: item.id,
    orgId: item.org_id,
    assessmentId: item.assessment_id,
    policyId: item.policy_id,
    obligationId: item.obligation_id,
    readinessStatus: item.readiness_status,
    controlRef: item.control_ref ?? null,
    priority,
    remediationPlan: item.remediation_plan ?? '',
    ownerName: item.owner_name,
    controlNotes: item.control_notes ?? '',
    evidenceLinks: Array.isArray(item.evidence_links) ? item.evidence_links : [],
    dueDate: item.due_date ? String(item.due_date).slice(0, 10) : null,
    pinnedPolicyRevisionHash: item.pinned_policy_revision_hash,
    pinnedSourceContentHash: item.pinned_source_content_hash,
    attestedBy: item.attested_by,
    attestedByEmail: item.attested_by_email ?? fallbackAttestedByEmail,
    attestedAt: item.attested_at ? new Date(item.attested_at).toISOString() : null,
    updatedAt: new Date(item.updated_at).toISOString(),
  };
}

export async function listOrgAssessments(
  query: DbQuery,
  orgId: string,
): Promise<AssessmentSummary[]> {
  const result = await query<{
    id: string;
    org_id: string;
    title: string;
    matter_or_system_ref: string | null;
    audiences: string[];
    jurisdictions: string[];
    selected_policy_ids: string[];
    catalog_version: string;
    status: 'active' | 'archived';
    created_at: string;
    updated_at: string;
    total: string;
    evidence_recorded: string;
    gap_identified: string;
    not_applicable_documented: string;
    drift_review_required: string;
    not_assessed: string;
    overdue_gaps: string;
    unacknowledged_drifts: string;
  }>(
    `SELECT a.id, a.org_id, a.title, a.matter_or_system_ref, a.audiences, a.jurisdictions,
            a.selected_policy_ids, a.catalog_version, a.status, a.created_at, a.updated_at,
            COUNT(r.id) AS total,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'evidence_recorded') AS evidence_recorded,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'gap_identified') AS gap_identified,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'not_applicable_documented') AS not_applicable_documented,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'drift_review_required') AS drift_review_required,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'not_assessed') AS not_assessed,
            COUNT(r.id) FILTER (
              WHERE r.readiness_status IN ('gap_identified', 'drift_review_required')
                AND r.due_date IS NOT NULL
                AND r.due_date < CURRENT_DATE
            ) AS overdue_gaps,
            (
              SELECT COUNT(*)
              FROM drift_events d
              WHERE d.assessment_id = a.id
                AND d.org_id = a.org_id
                AND d.acknowledged_at IS NULL
            ) AS unacknowledged_drifts
     FROM assessments a
     LEFT JOIN obligation_responses r
       ON r.assessment_id = a.id AND r.org_id = a.org_id
     WHERE a.org_id = $1
     GROUP BY a.id
     ORDER BY a.updated_at DESC`,
    [orgId],
  );

  return result.rows.map((row) => ({
    id: row.id,
    orgId: row.org_id,
    title: row.title,
    matterOrSystemRef: row.matter_or_system_ref,
    audiences: row.audiences ?? [],
    jurisdictions: row.jurisdictions ?? [],
    selectedPolicyIds: row.selected_policy_ids ?? [],
    catalogVersion: row.catalog_version,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    counts: {
      total: Number(row.total ?? 0),
      evidenceRecorded: Number(row.evidence_recorded ?? 0),
      gapIdentified: Number(row.gap_identified ?? 0),
      notApplicableDocumented: Number(row.not_applicable_documented ?? 0),
      driftReviewRequired: Number(row.drift_review_required ?? 0),
      notAssessed: Number(row.not_assessed ?? 0),
      overdueGaps: Number(row.overdue_gaps ?? 0),
      unacknowledgedDrifts: Number(row.unacknowledged_drifts ?? 0),
    },
  }));
}

export async function createAssessment(
  query: DbQuery,
  input: {
    orgId: string;
    userId: string;
    plan: SubscriptionPlan;
    planStatus?: string | null;
    title: string;
    matterOrSystemRef?: string | null;
    scope: PackScopeParams;
    catalog: AuditCatalog;
  },
): Promise<{ assessmentId: string; policyCount: number; obligationCount: number }> {
  const title = input.title.trim();
  if (title.length < 3 || title.length > 160) {
    throw new ValidationError('Assessment title must be between 3 and 160 characters.');
  }

  const effectivePlan = effectiveSubscriptionPlan({
    plan: input.plan,
    planStatus: input.planStatus ?? 'active',
  });
  const limit = PLAN_ASSESSMENT_LIMITS[effectivePlan];
  if (limit !== null) {
    const activeCount = await query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM assessments WHERE org_id = $1 AND status = 'active'`,
      [input.orgId],
    );
    if (Number(activeCount.rows[0]?.count ?? 0) >= limit) {
      throw new ConflictError(
        `Your ${effectivePlan} plan allows up to ${limit} active ${limit === 1 ? 'assessment' : 'assessments'}. Archive one or upgrade your plan for more.`,
      );
    }
  }

  const selected = selectPackScope(input.catalog, input.scope);
  if (selected.policies.length === 0) {
    throw new ValidationError('No verified Policai instruments matched that scope.');
  }

  await query(
    `INSERT INTO catalog_snapshots (catalog_version, generated_at, policy_count, obligation_count, payload)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (catalog_version) DO NOTHING`,
    [
      input.catalog.catalogVersion,
      input.catalog.generatedAt,
      input.catalog.policies.length,
      input.catalog.obligations.length,
      JSON.stringify(input.catalog),
    ],
  );

  const policyIds = selected.policies.map((policy) => policy.id);
  const created = await query<{ id: string }>(
    `INSERT INTO assessments (
       org_id, title, matter_or_system_ref, audiences, jurisdictions,
       selected_policy_ids, catalog_version, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      input.orgId,
      title,
      input.matterOrSystemRef?.trim().slice(0, 120) || null,
      input.scope.audiences,
      input.scope.jurisdictions,
      policyIds,
      input.catalog.catalogVersion,
      input.userId,
    ],
  );
  const assessmentId = created.rows[0].id;

  const policyById = new Map(selected.policies.map((policy) => [policy.id, policy]));
  const policiesWithObligations = new Set<string>();
  let seededRows = 0;

  for (const obligation of selected.obligations) {
    policiesWithObligations.add(obligation.policyId);
    const parent = policyById.get(obligation.policyId);
    const revisionHash = parent?.revisionHash ?? obligation.source.contentHash;
    const sourceHash = obligation.source.contentHash || parent?.sourceContentHash || '';
    await query(
      `INSERT INTO obligation_responses (
         org_id, assessment_id, policy_id, obligation_id,
         pinned_policy_revision_hash, pinned_source_content_hash
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (assessment_id, obligation_id) DO NOTHING`,
      [input.orgId, assessmentId, obligation.policyId, obligation.id, revisionHash, sourceHash],
    );
    seededRows += 1;
  }

  for (const policy of selected.policies) {
    if (policiesWithObligations.has(policy.id)) continue;
    await query(
      `INSERT INTO obligation_responses (
         org_id, assessment_id, policy_id, obligation_id,
         pinned_policy_revision_hash, pinned_source_content_hash
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (assessment_id, obligation_id) DO NOTHING`,
      [
        input.orgId,
        assessmentId,
        policy.id,
        makeInstrumentObligationId(policy.id),
        policy.revisionHash,
        policy.sourceContentHash,
      ],
    );
    seededRows += 1;
  }

  return {
    assessmentId,
    policyCount: selected.policies.length,
    obligationCount: seededRows,
  };
}

export async function getOrgAssessmentDetail(
  query: DbQuery,
  input: { orgId: string; assessmentId: string; todayDate?: string },
): Promise<AssessmentDetail | null> {
  if (!isUuid(input.assessmentId) || !isUuid(input.orgId)) return null;
  const assessmentRes = await query<{
    id: string;
    org_id: string;
    title: string;
    matter_or_system_ref: string | null;
    audiences: string[];
    jurisdictions: string[];
    selected_policy_ids: string[];
    catalog_version: string;
    status: 'active' | 'archived';
    created_at: string;
    updated_at: string;
    payload: AuditCatalog;
  }>(
    `SELECT a.id, a.org_id, a.title, a.matter_or_system_ref, a.audiences, a.jurisdictions,
            a.selected_policy_ids, a.catalog_version, a.status, a.created_at, a.updated_at,
            s.payload
     FROM assessments a
     JOIN catalog_snapshots s ON s.catalog_version = a.catalog_version
     WHERE a.id = $1 AND a.org_id = $2`,
    [input.assessmentId, input.orgId],
  );

  const row = assessmentRes.rows[0];
  if (!row) return null;

  const responsesRes = await query<ObligationResponseDbRow>(
    `SELECT r.id, r.org_id, r.assessment_id, r.policy_id, r.obligation_id, r.readiness_status,
            r.control_ref, r.priority, r.remediation_plan,
            r.owner_name, r.control_notes, r.evidence_links, r.due_date,
            r.pinned_policy_revision_hash, r.pinned_source_content_hash,
            r.attested_by, u.email AS attested_by_email, r.attested_at, r.updated_at
     FROM obligation_responses r
     LEFT JOIN users u ON u.id = r.attested_by
     WHERE r.assessment_id = $1 AND r.org_id = $2
     ORDER BY r.policy_id ASC, r.obligation_id ASC`,
    [input.assessmentId, input.orgId],
  );

  const responses: ObligationResponseRecord[] = responsesRes.rows.map((item) =>
    mapResponseRow(item),
  );

  const attestationsRes = await query<{
    id: string;
    response_id: string;
    obligation_id: string;
    policy_id: string;
    actor_email: string | null;
    previous_status: string | null;
    new_status: string;
    note: string | null;
    source_content_hash: string;
    created_at: string;
  }>(
    `SELECT e.id, e.response_id, r.obligation_id, r.policy_id, u.email AS actor_email,
            e.previous_status, e.new_status, e.note, e.source_content_hash, e.created_at
     FROM attestation_events e
     JOIN obligation_responses r ON r.id = e.response_id
     LEFT JOIN users u ON u.id = e.actor_user_id
     WHERE r.assessment_id = $1 AND e.org_id = $2
     ORDER BY e.created_at DESC
     LIMIT 200`,
    [input.assessmentId, input.orgId],
  );

  type DriftQueryRow = {
    id: string;
    policy_id: string;
    previous_revision_hash: string;
    new_revision_hash: string;
    previous_source_hash: string;
    new_source_hash: string;
    affected_obligation_count: number;
    detected_at: string;
    acknowledged_at: string | null;
    acknowledged_by_email: string | null;
    diff_summary_json?: AuditPolicyChunkDiff | null;
  };

  let driftRows: DriftQueryRow[];
  try {
    const driftRes = await query<DriftQueryRow>(
      `SELECT d.id, d.policy_id, d.previous_revision_hash, d.new_revision_hash,
              d.previous_source_hash, d.new_source_hash, d.affected_obligation_count,
              d.detected_at, d.acknowledged_at, u.email AS acknowledged_by_email,
              d.diff_summary_json
       FROM drift_events d
       LEFT JOIN users u ON u.id = d.acknowledged_by
       WHERE d.assessment_id = $1 AND d.org_id = $2
       ORDER BY d.detected_at DESC
       LIMIT 100`,
      [input.assessmentId, input.orgId],
    );
    driftRows = driftRes.rows;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code !== '42703') throw error;
    const legacyDriftRes = await query<DriftQueryRow>(
      `SELECT d.id, d.policy_id, d.previous_revision_hash, d.new_revision_hash,
              d.previous_source_hash, d.new_source_hash, d.affected_obligation_count,
              d.detected_at, d.acknowledged_at, u.email AS acknowledged_by_email
       FROM drift_events d
       LEFT JOIN users u ON u.id = d.acknowledged_by
       WHERE d.assessment_id = $1 AND d.org_id = $2
       ORDER BY d.detected_at DESC
       LIMIT 100`,
      [input.assessmentId, input.orgId],
    );
    driftRows = legacyDriftRes.rows;
  }

  const driftEvents: DriftEventRecord[] = driftRows.map((ev) => {
    const catalogDiff = row.payload.chunkDiffs?.[ev.policy_id];
    const resolvedDiff =
      ev.diff_summary_json ??
      (catalogDiff && catalogDiff.newSourceHash === ev.new_source_hash ? catalogDiff : null);
    return {
      id: ev.id,
      policyId: ev.policy_id,
      previousRevisionHash: ev.previous_revision_hash,
      newRevisionHash: ev.new_revision_hash,
      previousSourceHash: ev.previous_source_hash,
      newSourceHash: ev.new_source_hash,
      affectedObligationCount: ev.affected_obligation_count,
      detectedAt: new Date(ev.detected_at).toISOString(),
      acknowledgedAt: ev.acknowledged_at ? new Date(ev.acknowledged_at).toISOString() : null,
      acknowledgedByEmail: ev.acknowledged_by_email ?? null,
      ...(resolvedDiff ? { diffSummary: resolvedDiff } : {}),
    };
  });

  const todayDate = input.todayDate ?? new Date().toISOString().slice(0, 10);
  const counts = {
    total: responses.length,
    evidenceRecorded: responses.filter((r) => r.readinessStatus === 'evidence_recorded').length,
    gapIdentified: responses.filter((r) => r.readinessStatus === 'gap_identified').length,
    notApplicableDocumented: responses.filter(
      (r) => r.readinessStatus === 'not_applicable_documented',
    ).length,
    driftReviewRequired: responses.filter(
      (r) => r.readinessStatus === 'drift_review_required',
    ).length,
    notAssessed: responses.filter((r) => r.readinessStatus === 'not_assessed').length,
    overdueGaps: responses.filter(
      (r) =>
        (r.readinessStatus === 'gap_identified' ||
          r.readinessStatus === 'drift_review_required') &&
        r.dueDate !== null &&
        r.dueDate < todayDate,
    ).length,
    unacknowledgedDrifts: driftEvents.filter((ev) => !ev.acknowledgedAt).length,
  };

  return {
    assessment: {
      id: row.id,
      orgId: row.org_id,
      title: row.title,
      matterOrSystemRef: row.matter_or_system_ref,
      audiences: row.audiences ?? [],
      jurisdictions: row.jurisdictions ?? [],
      selectedPolicyIds: row.selected_policy_ids ?? [],
      catalogVersion: row.catalog_version,
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      counts,
    },
    catalog: row.payload,
    responses,
    attestations: attestationsRes.rows.map((ev) => ({
      id: ev.id,
      responseId: ev.response_id,
      obligationId: ev.obligation_id,
      policyId: ev.policy_id,
      actorEmail: ev.actor_email,
      previousStatus: ev.previous_status,
      newStatus: ev.new_status,
      note: ev.note,
      sourceContentHash: ev.source_content_hash,
      createdAt: new Date(ev.created_at).toISOString(),
    })),
    driftEvents,
  };
}

export async function updateAssessmentMeta(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId: string;
    actorRole: OrgRole;
    patch: {
      title?: string;
      matterOrSystemRef?: string | null;
      status?: 'active' | 'archived';
    };
  },
): Promise<AssessmentMetaRecord | null> {
  if (!hasMinimumRole(input.actorRole, 'auditor')) {
    throw new AuthError(403, 'Auditor or owner role is required to update assessment metadata.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId)) {
    return null;
  }

  const existingRes = await query<{
    id: string;
    title: string;
    matter_or_system_ref: string | null;
    status: 'active' | 'archived';
  }>(
    `SELECT id, title, matter_or_system_ref, status
     FROM assessments
     WHERE id = $1 AND org_id = $2`,
    [input.assessmentId, input.orgId],
  );
  const existing = existingRes.rows[0];
  if (!existing) return null;

  let nextTitle = existing.title;
  if (input.patch.title !== undefined) {
    const trimmed = input.patch.title.trim();
    if (trimmed.length < 3 || trimmed.length > 160) {
      throw new ValidationError('Assessment title must be between 3 and 160 characters.');
    }
    nextTitle = trimmed;
  }

  let nextRef = existing.matter_or_system_ref;
  if (input.patch.matterOrSystemRef !== undefined) {
    if (input.patch.matterOrSystemRef === null) {
      nextRef = null;
    } else {
      const trimmed = input.patch.matterOrSystemRef.trim();
      if (trimmed.length > 120) {
        throw new ValidationError('matterOrSystemRef must be 120 characters or fewer.');
      }
      nextRef = trimmed || null;
    }
  }

  let nextStatus = existing.status;
  if (input.patch.status !== undefined) {
    if (input.patch.status !== 'active' && input.patch.status !== 'archived') {
      throw new ValidationError('Assessment status must be active or archived.');
    }
    nextStatus = input.patch.status;
  }

  const nowIso = new Date().toISOString();
  const updatedRes = await query<{
    id: string;
    title: string;
    matter_or_system_ref: string | null;
    status: 'active' | 'archived';
    updated_at: string;
  }>(
    `UPDATE assessments
     SET title = $3,
         matter_or_system_ref = $4,
         status = $5,
         updated_at = $6::timestamptz
     WHERE id = $1 AND org_id = $2
     RETURNING id, title, matter_or_system_ref, status, updated_at`,
    [input.assessmentId, input.orgId, nextTitle, nextRef, nextStatus, nowIso],
  );
  const saved = updatedRes.rows[0];
  if (!saved) return null;

  return {
    id: saved.id,
    title: saved.title,
    matterOrSystemRef: saved.matter_or_system_ref,
    status: saved.status,
    updatedAt: new Date(saved.updated_at).toISOString(),
  };
}

export async function getResponseAttestationHistory(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId: string;
    responseId: string;
    actorRole: OrgRole;
  },
): Promise<{ responseId: string; events: AttestationEventRecord[] } | null> {
  if (!hasMinimumRole(input.actorRole, 'viewer')) {
    throw new AuthError(403, 'Viewer role or higher is required to view attestation history.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId) || !isUuid(input.responseId)) {
    return null;
  }

  const checkRes = await query<{ id: string }>(
    `SELECT id
     FROM obligation_responses
     WHERE id = $1 AND assessment_id = $2 AND org_id = $3`,
    [input.responseId, input.assessmentId, input.orgId],
  );
  if (checkRes.rows.length === 0) return null;

  const eventsRes = await query<{
    id: string;
    response_id: string;
    obligation_id: string;
    policy_id: string;
    actor_email: string | null;
    previous_status: string | null;
    new_status: string;
    note: string | null;
    source_content_hash: string;
    created_at: string;
  }>(
    `SELECT e.id, e.response_id, r.obligation_id, r.policy_id, u.email AS actor_email,
            e.previous_status, e.new_status, e.note, e.source_content_hash, e.created_at
     FROM attestation_events e
     JOIN obligation_responses r ON r.id = e.response_id
     LEFT JOIN users u ON u.id = e.actor_user_id
     WHERE e.response_id = $1 AND r.assessment_id = $2 AND e.org_id = $3
     ORDER BY e.created_at DESC
     LIMIT 200`,
    [input.responseId, input.assessmentId, input.orgId],
  );

  return {
    responseId: input.responseId,
    events: eventsRes.rows.map((ev) => ({
      id: ev.id,
      responseId: ev.response_id,
      obligationId: ev.obligation_id,
      policyId: ev.policy_id,
      actorEmail: ev.actor_email,
      previousStatus: ev.previous_status,
      newStatus: ev.new_status,
      note: ev.note,
      sourceContentHash: ev.source_content_hash,
      createdAt: new Date(ev.created_at).toISOString(),
    })),
  };
}

export async function updateObligationResponse(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId: string;
    responseId: string;
    actorUserId: string;
    actorEmail?: string | null;
    actorRole: OrgRole;
    patch: {
      readinessStatus?: ReadinessStatus;
      controlRef?: string | null;
      priority?: RemediationPriority;
      remediationPlan?: string;
      ownerName?: string | null;
      controlNotes?: string;
      evidenceLinks?: EvidenceLink[];
      dueDate?: string | null;
      attestationNote?: string | null;
    };
  },
): Promise<{
  updated: ObligationResponseRecord;
  attestationLogged: boolean;
  attestationEvent: AttestationEventRecord | null;
} | null> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(403, 'Contributor role or higher is required to update responses.');
  }
  if (!isUuid(input.responseId) || !isUuid(input.assessmentId) || !isUuid(input.orgId)) {
    return null;
  }

  const existingRes = await query<ObligationResponseDbRow & { assessment_status?: string }>(
    `SELECT r.id, r.org_id, r.assessment_id, r.policy_id, r.obligation_id, r.readiness_status,
            r.control_ref, r.priority, r.remediation_plan,
            r.owner_name, r.control_notes, r.evidence_links, r.due_date,
            r.pinned_policy_revision_hash, r.pinned_source_content_hash,
            r.attested_by, u.email AS attested_by_email, r.attested_at, r.updated_at,
            a.status AS assessment_status
     FROM obligation_responses r
     JOIN assessments a ON a.id = r.assessment_id AND a.org_id = r.org_id
     LEFT JOIN users u ON u.id = r.attested_by
     WHERE r.id = $1 AND r.assessment_id = $2 AND r.org_id = $3
     FOR SHARE OF a`,
    [input.responseId, input.assessmentId, input.orgId],
  );

  const existing = existingRes.rows[0];
  if (!existing) return null;
  assertAssessmentWritable(existing.assessment_status);

  const nextStatus = input.patch.readinessStatus ?? existing.readiness_status;
  if (!isReadinessStatus(nextStatus)) {
    throw new ValidationError('Invalid readiness status.');
  }

  const requiresAuditor = requiresAuditorForStatusTransition(
    existing.readiness_status,
    nextStatus,
  );

  if (requiresAuditor && !hasMinimumRole(input.actorRole, 'auditor')) {
    throw new AuthError(
      403,
      'Auditor or owner role is required to record sign-off, alter attested statuses, or clear drift review.',
    );
  }

  const nextOwner =
    input.patch.ownerName !== undefined
      ? input.patch.ownerName?.trim().slice(0, 120) || null
      : existing.owner_name;
  const nextNotes =
    input.patch.controlNotes !== undefined
      ? input.patch.controlNotes.slice(0, 4000)
      : existing.control_notes;
  const nextLinks =
    input.patch.evidenceLinks !== undefined
      ? parseEvidenceLinks(input.patch.evidenceLinks)
      : existing.evidence_links;
  const nextDueDate =
    input.patch.dueDate !== undefined
      ? validateDueDate(input.patch.dueDate)
      : existing.due_date
        ? String(existing.due_date).slice(0, 10)
        : null;
  const nextControlRef =
    input.patch.controlRef !== undefined
      ? validateControlRef(input.patch.controlRef)
      : existing.control_ref ?? null;
  const nextPriority =
    input.patch.priority !== undefined
      ? validatePriority(input.patch.priority)
      : isRemediationPriority(existing.priority)
        ? existing.priority
        : 'medium';
  const nextRemediationPlan =
    input.patch.remediationPlan !== undefined
      ? validateRemediationPlan(input.patch.remediationPlan)
      : existing.remediation_plan ?? '';

  const statusChanged = nextStatus !== existing.readiness_status;
  const shouldAttest = statusChanged && AUDITOR_ONLY_STATUSES.has(nextStatus);
  const nowIso = new Date().toISOString();

  const updatedRes = await query<ObligationResponseDbRow>(
    `WITH updated AS (
       UPDATE obligation_responses
       SET readiness_status = $4,
           owner_name = $5,
           control_notes = $6,
           evidence_links = $7::jsonb,
           due_date = $8,
           control_ref = $9,
           priority = $10,
           remediation_plan = $11,
           attested_by = CASE WHEN $12::boolean THEN $13::uuid ELSE attested_by END,
           attested_at = CASE WHEN $12::boolean THEN $14::timestamptz ELSE attested_at END,
           updated_at = $14::timestamptz
       WHERE id = $1 AND assessment_id = $2 AND org_id = $3
       RETURNING id, org_id, assessment_id, policy_id, obligation_id, readiness_status,
                 control_ref, priority, remediation_plan,
                 owner_name, control_notes, evidence_links, due_date,
                 pinned_policy_revision_hash, pinned_source_content_hash,
                 attested_by, attested_at, updated_at
     )
     SELECT updated.*, u.email AS attested_by_email
     FROM updated
     LEFT JOIN users u ON u.id = updated.attested_by`,
    [
      input.responseId,
      input.assessmentId,
      input.orgId,
      nextStatus,
      nextOwner,
      nextNotes,
      JSON.stringify(nextLinks),
      nextDueDate,
      nextControlRef,
      nextPriority,
      nextRemediationPlan,
      shouldAttest,
      input.actorUserId,
      nowIso,
    ],
  );

  await query(`UPDATE assessments SET updated_at = $3 WHERE id = $1 AND org_id = $2`, [
    input.assessmentId,
    input.orgId,
    nowIso,
  ]);

  const saved = updatedRes.rows[0];
  let attestationLogged = false;
  let attestationEvent: AttestationEventRecord | null = null;
  const note = input.patch.attestationNote?.trim().slice(0, 600) || null;
  if (statusChanged || note) {
    const eventRes = await query<{
      id: string;
      response_id: string;
      actor_email: string | null;
      previous_status: string | null;
      new_status: string;
      note: string | null;
      source_content_hash: string;
      created_at: string;
    }>(
      `WITH inserted AS (
         INSERT INTO attestation_events (
           org_id, response_id, actor_user_id, previous_status, new_status, note, source_content_hash
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, response_id, actor_user_id, previous_status, new_status, note, source_content_hash, created_at
       )
       SELECT inserted.id, inserted.response_id, u.email AS actor_email,
              inserted.previous_status, inserted.new_status, inserted.note,
              inserted.source_content_hash, inserted.created_at
       FROM inserted
       LEFT JOIN users u ON u.id = inserted.actor_user_id`,
      [
        input.orgId,
        input.responseId,
        input.actorUserId,
        existing.readiness_status,
        nextStatus,
        note,
        existing.pinned_source_content_hash,
      ],
    );
    attestationLogged = true;
    const evRow = eventRes.rows[0];
    if (evRow) {
      attestationEvent = {
        id: evRow.id,
        responseId: evRow.response_id,
        obligationId: saved.obligation_id,
        policyId: saved.policy_id,
        actorEmail: evRow.actor_email ?? input.actorEmail ?? null,
        previousStatus: evRow.previous_status,
        newStatus: evRow.new_status,
        note: evRow.note,
        sourceContentHash: evRow.source_content_hash,
        createdAt: new Date(evRow.created_at).toISOString(),
      };
    }
  }

  const fallbackEmail = shouldAttest
    ? (input.actorEmail ?? null)
    : (existing.attested_by_email ?? null);

  return {
    updated: mapResponseRow(saved, fallbackEmail),
    attestationLogged,
    attestationEvent,
  };
}

export async function bulkUpdateObligationResponses(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId: string;
    actorRole: OrgRole;
    responseIds: string[];
    patch: {
      ownerName?: string | null;
      dueDate?: string | null;
      priority?: RemediationPriority;
      controlRef?: string | null;
      readinessStatus?: unknown;
    };
  },
): Promise<{ updatedCount: number; updated: ObligationResponseRecord[] }> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(403, 'Contributor role or higher is required for bulk updates.');
  }
  if (input.patch.readinessStatus !== undefined) {
    throw new ValidationError(
      'Bulk updates cannot modify readinessStatus; update individual obligations to preserve attestation integrity.',
    );
  }
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId)) {
    throw new ValidationError('Invalid assessment or organisation identifier.');
  }
  if (!Array.isArray(input.responseIds) || input.responseIds.length === 0) {
    throw new ValidationError('Select between 1 and 100 responses to update.');
  }

  const uniqueIds = Array.from(new Set(input.responseIds));
  if (uniqueIds.length > 100) {
    throw new ValidationError('Bulk updates support at most 100 responses per request.');
  }
  for (const id of uniqueIds) {
    if (typeof id !== 'string' || !isUuid(id)) {
      throw new ValidationError(`Invalid response UUID: ${String(id)}`);
    }
  }

  const setClauses: string[] = [];
  const params: unknown[] = [uniqueIds, input.assessmentId, input.orgId];

  if (input.patch.ownerName !== undefined) {
    params.push(input.patch.ownerName?.trim().slice(0, 120) || null);
    setClauses.push(`owner_name = $${params.length}`);
  }
  if (input.patch.dueDate !== undefined) {
    params.push(validateDueDate(input.patch.dueDate));
    setClauses.push(`due_date = $${params.length}`);
  }
  if (input.patch.priority !== undefined) {
    params.push(validatePriority(input.patch.priority));
    setClauses.push(`priority = $${params.length}`);
  }
  if (input.patch.controlRef !== undefined) {
    params.push(validateControlRef(input.patch.controlRef));
    setClauses.push(`control_ref = $${params.length}`);
  }

  if (setClauses.length === 0) {
    throw new ValidationError('Provide at least one field (ownerName, dueDate, priority, controlRef) to update.');
  }

  const assessmentRes = await query<{ status: string }>(
    `SELECT status FROM assessments WHERE id = $1 AND org_id = $2 FOR SHARE`,
    [input.assessmentId, input.orgId],
  );
  assertAssessmentWritable(assessmentRes.rows[0]?.status);

  const nowIso = new Date().toISOString();
  params.push(nowIso);
  setClauses.push(`updated_at = $${params.length}::timestamptz`);

  const updatedRes = await query<ObligationResponseDbRow>(
    `WITH updated AS (
       UPDATE obligation_responses
       SET ${setClauses.join(', ')}
       WHERE id = ANY($1::uuid[]) AND assessment_id = $2 AND org_id = $3
       RETURNING id, org_id, assessment_id, policy_id, obligation_id, readiness_status,
                 control_ref, priority, remediation_plan,
                 owner_name, control_notes, evidence_links, due_date,
                 pinned_policy_revision_hash, pinned_source_content_hash,
                 attested_by, attested_at, updated_at
     )
     SELECT updated.*, u.email AS attested_by_email
     FROM updated
     LEFT JOIN users u ON u.id = updated.attested_by
     ORDER BY updated.policy_id ASC, updated.obligation_id ASC`,
    params,
  );

  const updated = updatedRes.rows.map((item) => mapResponseRow(item));

  if (updated.length > 0) {
    await query(`UPDATE assessments SET updated_at = $3 WHERE id = $1 AND org_id = $2`, [
      input.assessmentId,
      input.orgId,
      nowIso,
    ]);
  }

  return {
    updatedCount: updated.length,
    updated,
  };
}
