import type { OrgRole } from './auth';
import { AuthError, hasMinimumRole } from './auth';
import type { AuditCatalog, PackScopeParams } from './catalog';
import { selectPackScope } from './catalog';
import type { DbQuery } from './db';
import type { SubscriptionPlan } from './pricing';

export const READINESS_STATUSES = [
  'not_assessed',
  'evidence_recorded',
  'gap_identified',
  'not_applicable_documented',
  'drift_review_required',
] as const;

export type ReadinessStatus = (typeof READINESS_STATUSES)[number];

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
  };
}

export interface ObligationResponseRecord {
  id: string;
  orgId: string;
  assessmentId: string;
  policyId: string;
  obligationId: string;
  readinessStatus: ReadinessStatus;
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
}

export interface AssessmentDetail {
  assessment: AssessmentSummary;
  catalog: AuditCatalog;
  responses: ObligationResponseRecord[];
  attestations: AttestationEventRecord[];
  driftEvents: DriftEventRecord[];
}

export const PLAN_ASSESSMENT_LIMITS: Readonly<Record<SubscriptionPlan, number | null>> = {
  free: 1,
  practitioner: 3,
  team: null,
  enterprise: null,
};

const AUDITOR_ONLY_STATUSES = new Set<ReadinessStatus>([
  'evidence_recorded',
  'not_applicable_documented',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function isReadinessStatus(value: unknown): value is ReadinessStatus {
  return (
    typeof value === 'string' &&
    (READINESS_STATUSES as readonly string[]).includes(value)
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
      throw new Error(`Invalid evidence URL: ${rawUrl}`);
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error(`Evidence URL must use http or https: ${rawUrl}`);
    }
    parsed.push({
      label: (rawLabel || parsedUrl.hostname).slice(0, 140),
      url: parsedUrl.toString().slice(0, 1000),
    });
  }
  return parsed.slice(0, 20);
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
  }>(
    `SELECT a.id, a.org_id, a.title, a.matter_or_system_ref, a.audiences, a.jurisdictions,
            a.selected_policy_ids, a.catalog_version, a.status, a.created_at, a.updated_at,
            COUNT(r.id) AS total,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'evidence_recorded') AS evidence_recorded,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'gap_identified') AS gap_identified,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'not_applicable_documented') AS not_applicable_documented,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'drift_review_required') AS drift_review_required,
            COUNT(r.id) FILTER (WHERE r.readiness_status = 'not_assessed') AS not_assessed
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
    },
  }));
}

export async function createAssessment(
  query: DbQuery,
  input: {
    orgId: string;
    userId: string;
    plan: SubscriptionPlan;
    title: string;
    matterOrSystemRef?: string | null;
    scope: PackScopeParams;
    catalog: AuditCatalog;
  },
): Promise<{ assessmentId: string; policyCount: number; obligationCount: number }> {
  const title = input.title.trim();
  if (title.length < 3 || title.length > 160) {
    throw new Error('Assessment title must be between 3 and 160 characters.');
  }

  const limit = PLAN_ASSESSMENT_LIMITS[input.plan];
  if (limit !== null) {
    const activeCount = await query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM assessments WHERE org_id = $1 AND status = 'active'`,
      [input.orgId],
    );
    if (Number(activeCount.rows[0]?.count ?? 0) >= limit) {
      throw new Error(
        `Your ${input.plan} plan allows up to ${limit} active assessment(s). Upgrade to Practitioner or Team for more.`,
      );
    }
  }

  const selected = selectPackScope(input.catalog, input.scope);
  if (selected.policies.length === 0) {
    throw new Error('No verified Policai instruments matched that scope.');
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
  for (const obligation of selected.obligations) {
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
  }

  return {
    assessmentId,
    policyCount: selected.policies.length,
    obligationCount: selected.obligations.length,
  };
}

export async function getOrgAssessmentDetail(
  query: DbQuery,
  input: { orgId: string; assessmentId: string },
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

  const responsesRes = await query<{
    id: string;
    org_id: string;
    assessment_id: string;
    policy_id: string;
    obligation_id: string;
    readiness_status: ReadinessStatus;
    owner_name: string | null;
    control_notes: string;
    evidence_links: EvidenceLink[];
    due_date: string | null;
    pinned_policy_revision_hash: string;
    pinned_source_content_hash: string;
    attested_by: string | null;
    attested_by_email: string | null;
    attested_at: string | null;
    updated_at: string;
  }>(
    `SELECT r.id, r.org_id, r.assessment_id, r.policy_id, r.obligation_id, r.readiness_status,
            r.owner_name, r.control_notes, r.evidence_links, r.due_date,
            r.pinned_policy_revision_hash, r.pinned_source_content_hash,
            r.attested_by, u.email AS attested_by_email, r.attested_at, r.updated_at
     FROM obligation_responses r
     LEFT JOIN users u ON u.id = r.attested_by
     WHERE r.assessment_id = $1 AND r.org_id = $2
     ORDER BY r.policy_id ASC, r.obligation_id ASC`,
    [input.assessmentId, input.orgId],
  );

  const responses: ObligationResponseRecord[] = responsesRes.rows.map((item) => ({
    id: item.id,
    orgId: item.org_id,
    assessmentId: item.assessment_id,
    policyId: item.policy_id,
    obligationId: item.obligation_id,
    readinessStatus: item.readiness_status,
    ownerName: item.owner_name,
    controlNotes: item.control_notes ?? '',
    evidenceLinks: Array.isArray(item.evidence_links) ? item.evidence_links : [],
    dueDate: item.due_date ? String(item.due_date).slice(0, 10) : null,
    pinnedPolicyRevisionHash: item.pinned_policy_revision_hash,
    pinnedSourceContentHash: item.pinned_source_content_hash,
    attestedBy: item.attested_by,
    attestedByEmail: item.attested_by_email,
    attestedAt: item.attested_at ? new Date(item.attested_at).toISOString() : null,
    updatedAt: new Date(item.updated_at).toISOString(),
  }));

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
     LIMIT 50`,
    [input.assessmentId, input.orgId],
  );

  const driftRes = await query<{
    id: string;
    policy_id: string;
    previous_revision_hash: string;
    new_revision_hash: string;
    previous_source_hash: string;
    new_source_hash: string;
    affected_obligation_count: number;
    detected_at: string;
    acknowledged_at: string | null;
  }>(
    `SELECT id, policy_id, previous_revision_hash, new_revision_hash,
            previous_source_hash, new_source_hash, affected_obligation_count,
            detected_at, acknowledged_at
     FROM drift_events
     WHERE assessment_id = $1 AND org_id = $2
     ORDER BY detected_at DESC
     LIMIT 25`,
    [input.assessmentId, input.orgId],
  );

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
    driftEvents: driftRes.rows.map((ev) => ({
      id: ev.id,
      policyId: ev.policy_id,
      previousRevisionHash: ev.previous_revision_hash,
      newRevisionHash: ev.new_revision_hash,
      previousSourceHash: ev.previous_source_hash,
      newSourceHash: ev.new_source_hash,
      affectedObligationCount: ev.affected_obligation_count,
      detectedAt: new Date(ev.detected_at).toISOString(),
      acknowledgedAt: ev.acknowledged_at ? new Date(ev.acknowledged_at).toISOString() : null,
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
    actorRole: OrgRole;
    patch: {
      readinessStatus?: ReadinessStatus;
      ownerName?: string | null;
      controlNotes?: string;
      evidenceLinks?: EvidenceLink[];
      dueDate?: string | null;
      attestationNote?: string | null;
    };
  },
): Promise<{ updated: ObligationResponseRecord; attestationLogged: boolean } | null> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(403, 'Contributor role or higher is required to update responses.');
  }
  if (!isUuid(input.responseId) || !isUuid(input.assessmentId) || !isUuid(input.orgId)) {
    return null;
  }

  const existingRes = await query<{
    id: string;
    org_id: string;
    assessment_id: string;
    policy_id: string;
    obligation_id: string;
    readiness_status: ReadinessStatus;
    owner_name: string | null;
    control_notes: string;
    evidence_links: EvidenceLink[];
    due_date: string | null;
    pinned_policy_revision_hash: string;
    pinned_source_content_hash: string;
    attested_by: string | null;
    attested_at: string | null;
  }>(
    `SELECT id, org_id, assessment_id, policy_id, obligation_id, readiness_status,
            owner_name, control_notes, evidence_links, due_date,
            pinned_policy_revision_hash, pinned_source_content_hash,
            attested_by, attested_at
     FROM obligation_responses
     WHERE id = $1 AND assessment_id = $2 AND org_id = $3`,
    [input.responseId, input.assessmentId, input.orgId],
  );

  const existing = existingRes.rows[0];
  if (!existing) return null;

  const nextStatus = input.patch.readinessStatus ?? existing.readiness_status;
  if (!isReadinessStatus(nextStatus)) {
    throw new Error('Invalid readiness status.');
  }

  const requiresAuditor =
    (nextStatus !== existing.readiness_status && AUDITOR_ONLY_STATUSES.has(nextStatus)) ||
    (existing.readiness_status === 'drift_review_required' &&
      nextStatus !== 'drift_review_required');

  if (requiresAuditor && !hasMinimumRole(input.actorRole, 'auditor')) {
    throw new AuthError(
      403,
      'Auditor or owner role is required to record sign-off or clear drift review.',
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
  let nextDueDate = existing.due_date ? String(existing.due_date).slice(0, 10) : null;
  if (input.patch.dueDate !== undefined) {
    if (!input.patch.dueDate) {
      nextDueDate = null;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(input.patch.dueDate)) {
      nextDueDate = input.patch.dueDate;
    } else {
      throw new Error('dueDate must be formatted as YYYY-MM-DD.');
    }
  }

  const statusChanged = nextStatus !== existing.readiness_status;
  const shouldAttest = statusChanged && AUDITOR_ONLY_STATUSES.has(nextStatus);
  const nowIso = new Date().toISOString();

  const updatedRes = await query<{
    id: string;
    org_id: string;
    assessment_id: string;
    policy_id: string;
    obligation_id: string;
    readiness_status: ReadinessStatus;
    owner_name: string | null;
    control_notes: string;
    evidence_links: EvidenceLink[];
    due_date: string | null;
    pinned_policy_revision_hash: string;
    pinned_source_content_hash: string;
    attested_by: string | null;
    attested_at: string | null;
    updated_at: string;
  }>(
    `UPDATE obligation_responses
     SET readiness_status = $4,
         owner_name = $5,
         control_notes = $6,
         evidence_links = $7::jsonb,
         due_date = $8,
         attested_by = CASE WHEN $9::boolean THEN $10::uuid ELSE attested_by END,
         attested_at = CASE WHEN $9::boolean THEN $11::timestamptz ELSE attested_at END,
         updated_at = $11::timestamptz
     WHERE id = $1 AND assessment_id = $2 AND org_id = $3
     RETURNING id, org_id, assessment_id, policy_id, obligation_id, readiness_status,
               owner_name, control_notes, evidence_links, due_date,
               pinned_policy_revision_hash, pinned_source_content_hash,
               attested_by, attested_at, updated_at`,
    [
      input.responseId,
      input.assessmentId,
      input.orgId,
      nextStatus,
      nextOwner,
      nextNotes,
      JSON.stringify(nextLinks),
      nextDueDate,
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

  let attestationLogged = false;
  const note = input.patch.attestationNote?.trim().slice(0, 600) || null;
  if (statusChanged || note) {
    await query(
      `INSERT INTO attestation_events (
         org_id, response_id, actor_user_id, previous_status, new_status, note, source_content_hash
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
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
  }

  const saved = updatedRes.rows[0];
  return {
    updated: {
      id: saved.id,
      orgId: saved.org_id,
      assessmentId: saved.assessment_id,
      policyId: saved.policy_id,
      obligationId: saved.obligation_id,
      readinessStatus: saved.readiness_status,
      ownerName: saved.owner_name,
      controlNotes: saved.control_notes ?? '',
      evidenceLinks: Array.isArray(saved.evidence_links) ? saved.evidence_links : [],
      dueDate: saved.due_date ? String(saved.due_date).slice(0, 10) : null,
      pinnedPolicyRevisionHash: saved.pinned_policy_revision_hash,
      pinnedSourceContentHash: saved.pinned_source_content_hash,
      attestedBy: saved.attested_by,
      attestedByEmail: null,
      attestedAt: saved.attested_at ? new Date(saved.attested_at).toISOString() : null,
      updatedAt: new Date(saved.updated_at).toISOString(),
    },
    attestationLogged,
  };
}
