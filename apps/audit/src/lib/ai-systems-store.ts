import {
  AI_SYSTEM_LIMITS,
  getAiSystemRiskTierOrder,
  isAiSystemDataClassification,
  isAiSystemDeploymentStatus,
  isAiSystemRiskTier,
  type AiSystemDataClassification,
  type AiSystemDeploymentStatus,
  type AiSystemRecord,
  type AiSystemRiskTier,
  type CreateAiSystemInput,
  type UpdateAiSystemInput,
} from './ai-systems-types';
import { AuthError, hasMinimumRole, type OrgRole } from './auth';
import type { DbQuery } from './db';
import { ValidationError } from './errors';
import { assertAssessmentWritable, isUuid } from './workspace';

const PG_UNDEFINED_TABLE = '42P01';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isUndefinedTableError(error: unknown): boolean {
  return (error as { code?: string } | null | undefined)?.code === PG_UNDEFINED_TABLE;
}

interface AiSystemDbRow {
  id: string;
  org_id: string;
  assessment_id: string;
  name: string;
  vendor: string;
  model_or_platform: string;
  deployment_status: AiSystemDeploymentStatus;
  risk_tier: AiSystemRiskTier;
  owner_name: string;
  owner_email: string;
  data_classification: AiSystemDataClassification;
  uses_adm_app17: boolean;
  purpose_summary: string;
  last_reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrgAiSystemSummaryRecord {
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
  lastReviewedAt: string | null;
  updatedAt: string;
}

export interface OrgDriftSystemImpactSummary {
  impactedSystemCount: number;
  impactedSystemNames: string[];
  byPolicyId: Record<string, { count: number; systemNames: string[] }>;
}

export interface CreateAiSystemStoreInput extends CreateAiSystemInput {
  orgId: string;
  assessmentId: string;
  actorUserId: string;
  actorRole: OrgRole;
}

export interface UpdateAiSystemStoreInput {
  orgId: string;
  assessmentId: string;
  systemId: string;
  actorUserId: string;
  actorRole: OrgRole;
  patch: UpdateAiSystemInput;
}

export interface DeleteAiSystemStoreInput {
  orgId: string;
  assessmentId: string;
  systemId: string;
  actorRole: OrgRole;
}

function mapAiSystemRow(
  row: AiSystemDbRow,
  linkedObligationIds: string[],
  linkedReviewIds: string[],
): AiSystemRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    assessmentId: row.assessment_id,
    name: row.name,
    vendor: row.vendor ?? '',
    modelOrPlatform: row.model_or_platform ?? '',
    deploymentStatus: isAiSystemDeploymentStatus(row.deployment_status)
      ? row.deployment_status
      : 'planned',
    riskTier: isAiSystemRiskTier(row.risk_tier) ? row.risk_tier : 'medium',
    ownerName: row.owner_name ?? '',
    ownerEmail: row.owner_email ?? '',
    dataClassification: isAiSystemDataClassification(row.data_classification)
      ? row.data_classification
      : 'internal',
    usesAdmApp17: Boolean(row.uses_adm_app17),
    purposeSummary: row.purpose_summary ?? '',
    linkedObligationIds,
    linkedReviewIds,
    lastReviewedAt: row.last_reviewed_at
      ? new Date(row.last_reviewed_at).toISOString()
      : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function sortAiSystems(systems: AiSystemRecord[]): AiSystemRecord[] {
  return [...systems].sort((a, b) => {
    const riskDiff = getAiSystemRiskTierOrder(a.riskTier) - getAiSystemRiskTierOrder(b.riskTier);
    if (riskDiff !== 0) return riskDiff;
    const updatedDiff = b.updatedAt.localeCompare(a.updatedAt);
    if (updatedDiff !== 0) return updatedDiff;
    return a.name.localeCompare(b.name, 'en');
  });
}

function validateSystemName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new ValidationError(
      `System name must be between ${AI_SYSTEM_LIMITS.nameMin} and ${AI_SYSTEM_LIMITS.nameMax} characters.`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length < AI_SYSTEM_LIMITS.nameMin || trimmed.length > AI_SYSTEM_LIMITS.nameMax) {
    throw new ValidationError(
      `System name must be between ${AI_SYSTEM_LIMITS.nameMin} and ${AI_SYSTEM_LIMITS.nameMax} characters.`,
    );
  }
  return trimmed;
}

function validateVendor(value: unknown): string {
  if (typeof value !== 'string') {
    throw new ValidationError(
      `Vendor must be between ${AI_SYSTEM_LIMITS.vendorMin} and ${AI_SYSTEM_LIMITS.vendorMax} characters.`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length < AI_SYSTEM_LIMITS.vendorMin || trimmed.length > AI_SYSTEM_LIMITS.vendorMax) {
    throw new ValidationError(
      `Vendor must be between ${AI_SYSTEM_LIMITS.vendorMin} and ${AI_SYSTEM_LIMITS.vendorMax} characters.`,
    );
  }
  return trimmed;
}

function validateModelOrPlatform(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new ValidationError(
      `Model or platform must be ${AI_SYSTEM_LIMITS.modelOrPlatformMax} characters or fewer.`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length > AI_SYSTEM_LIMITS.modelOrPlatformMax) {
    throw new ValidationError(
      `Model or platform must be ${AI_SYSTEM_LIMITS.modelOrPlatformMax} characters or fewer.`,
    );
  }
  return trimmed;
}

function validateDeploymentStatus(value: unknown): AiSystemDeploymentStatus {
  if (value === undefined) return 'planned';
  if (!isAiSystemDeploymentStatus(value)) {
    throw new ValidationError(
      'Deployment status must be planned, pilot, production, or retired.',
    );
  }
  return value;
}

function validateRiskTier(value: unknown): AiSystemRiskTier {
  if (value === undefined) return 'medium';
  if (!isAiSystemRiskTier(value)) {
    throw new ValidationError('Risk tier must be low, medium, high, or critical.');
  }
  return value;
}

function validateDataClassification(value: unknown): AiSystemDataClassification {
  if (value === undefined) return 'internal';
  if (!isAiSystemDataClassification(value)) {
    throw new ValidationError(
      'Data classification must be public, internal, confidential_client, personal_information, or court_restricted.',
    );
  }
  return value;
}

function validateOwnerName(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new ValidationError(
      `Owner name must be ${AI_SYSTEM_LIMITS.ownerNameMax} characters or fewer.`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length > AI_SYSTEM_LIMITS.ownerNameMax) {
    throw new ValidationError(
      `Owner name must be ${AI_SYSTEM_LIMITS.ownerNameMax} characters or fewer.`,
    );
  }
  return trimmed;
}

function validateOwnerEmail(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new ValidationError('Owner email must be a valid email address.');
  }
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.length > AI_SYSTEM_LIMITS.ownerEmailMax || !EMAIL_RE.test(trimmed)) {
    throw new ValidationError('Owner email must be a valid email address.');
  }
  return trimmed;
}

function validatePurposeSummary(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new ValidationError(
      `Purpose summary must be ${AI_SYSTEM_LIMITS.purposeSummaryMax} characters or fewer.`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length > AI_SYSTEM_LIMITS.purposeSummaryMax) {
    throw new ValidationError(
      `Purpose summary must be ${AI_SYSTEM_LIMITS.purposeSummaryMax} characters or fewer.`,
    );
  }
  return trimmed;
}

function validateUsesAdmApp17(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') {
    throw new ValidationError('usesAdmApp17 must be a boolean.');
  }
  return value;
}

function validateLastReviewedAt(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new ValidationError('lastReviewedAt must be a valid ISO timestamp or null.');
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError('lastReviewedAt must be a valid ISO timestamp or null.');
  }
  return parsed.toISOString();
}

function validateLinkedObligationIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ValidationError('linkedObligationIds must be an array of obligation identifiers.');
  }
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new ValidationError('Each linked obligation identifier must be a string.');
    }
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > AI_SYSTEM_LIMITS.obligationIdMax) {
      throw new ValidationError(
        `Obligation identifier must be ${AI_SYSTEM_LIMITS.obligationIdMax} characters or fewer.`,
      );
    }
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
    if (normalized.length > AI_SYSTEM_LIMITS.maxLinkedObligations) {
      throw new ValidationError(
        `A system can link at most ${AI_SYSTEM_LIMITS.maxLinkedObligations} obligations.`,
      );
    }
  }
  return normalized;
}

function validateLinkedReviewIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ValidationError('linkedReviewIds must be an array of review UUIDs.');
  }
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !isUuid(item.trim())) {
      throw new ValidationError('Each linked review identifier must be a valid UUID.');
    }
    const trimmed = item.trim();
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
    if (normalized.length > AI_SYSTEM_LIMITS.maxLinkedReviews) {
      throw new ValidationError(
        `A system can link at most ${AI_SYSTEM_LIMITS.maxLinkedReviews} document reviews.`,
      );
    }
  }
  return normalized;
}

export function parseCreateAiSystemInput(
  body: Record<string, unknown>,
): CreateAiSystemInput {
  return {
    name: validateSystemName(body.name),
    vendor: validateVendor(body.vendor),
    modelOrPlatform: validateModelOrPlatform(body.modelOrPlatform),
    deploymentStatus: validateDeploymentStatus(body.deploymentStatus),
    riskTier: validateRiskTier(body.riskTier),
    ownerName: validateOwnerName(body.ownerName),
    ownerEmail: validateOwnerEmail(body.ownerEmail),
    dataClassification: validateDataClassification(body.dataClassification),
    usesAdmApp17: validateUsesAdmApp17(body.usesAdmApp17),
    purposeSummary: validatePurposeSummary(body.purposeSummary),
    linkedObligationIds: validateLinkedObligationIds(body.linkedObligationIds),
    linkedReviewIds: validateLinkedReviewIds(body.linkedReviewIds),
    lastReviewedAt: validateLastReviewedAt(body.lastReviewedAt),
  };
}

export function parseUpdateAiSystemInput(
  body: Record<string, unknown>,
): UpdateAiSystemInput {
  const patch: UpdateAiSystemInput = {};
  if (body.name !== undefined) patch.name = validateSystemName(body.name);
  if (body.vendor !== undefined) patch.vendor = validateVendor(body.vendor);
  if (body.modelOrPlatform !== undefined) {
    patch.modelOrPlatform = validateModelOrPlatform(body.modelOrPlatform);
  }
  if (body.deploymentStatus !== undefined) {
    patch.deploymentStatus = validateDeploymentStatus(body.deploymentStatus);
  }
  if (body.riskTier !== undefined) patch.riskTier = validateRiskTier(body.riskTier);
  if (body.ownerName !== undefined) patch.ownerName = validateOwnerName(body.ownerName);
  if (body.ownerEmail !== undefined) patch.ownerEmail = validateOwnerEmail(body.ownerEmail);
  if (body.dataClassification !== undefined) {
    patch.dataClassification = validateDataClassification(body.dataClassification);
  }
  if (body.usesAdmApp17 !== undefined) {
    patch.usesAdmApp17 = validateUsesAdmApp17(body.usesAdmApp17);
  }
  if (body.purposeSummary !== undefined) {
    patch.purposeSummary = validatePurposeSummary(body.purposeSummary);
  }
  if (body.linkedObligationIds !== undefined) {
    patch.linkedObligationIds = validateLinkedObligationIds(body.linkedObligationIds);
  }
  if (body.linkedReviewIds !== undefined) {
    patch.linkedReviewIds = validateLinkedReviewIds(body.linkedReviewIds);
  }
  if (body.lastReviewedAt !== undefined) {
    patch.lastReviewedAt = validateLastReviewedAt(body.lastReviewedAt);
  }
  return patch;
}

async function replaceSystemObligations(
  query: DbQuery,
  input: {
    systemId: string;
    orgId: string;
    assessmentId: string;
    obligationIds: readonly string[];
  },
): Promise<string[]> {
  await query(
    `DELETE FROM ai_system_obligations
     WHERE system_id = $1 AND assessment_id = $2 AND org_id = $3`,
    [input.systemId, input.assessmentId, input.orgId],
  );
  if (input.obligationIds.length === 0) return [];

  const valueTuples: string[] = [];
  const params: unknown[] = [];
  for (const obligationId of input.obligationIds) {
    const base = params.length;
    params.push(input.systemId, input.orgId, input.assessmentId, obligationId);
    valueTuples.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`);
  }

  await query(
    `INSERT INTO ai_system_obligations (system_id, org_id, assessment_id, obligation_id)
     VALUES ${valueTuples.join(', ')}
     ON CONFLICT (system_id, obligation_id) DO NOTHING`,
    params,
  );
  return [...input.obligationIds];
}

async function replaceSystemReviews(
  query: DbQuery,
  input: {
    systemId: string;
    orgId: string;
    assessmentId: string;
    reviewIds: readonly string[];
  },
): Promise<string[]> {
  await query(
    `DELETE FROM ai_system_reviews
     WHERE system_id = $1 AND assessment_id = $2 AND org_id = $3`,
    [input.systemId, input.assessmentId, input.orgId],
  );
  if (input.reviewIds.length === 0) return [];

  const inserted = await query<{ review_id: string }>(
    `INSERT INTO ai_system_reviews (system_id, org_id, assessment_id, review_id)
     SELECT $1, $2, $3, r.id
     FROM document_reviews r
     WHERE r.org_id = $2 AND r.assessment_id = $3 AND r.id = ANY($4::uuid[])
     ON CONFLICT (system_id, review_id) DO NOTHING
     RETURNING review_id`,
    [input.systemId, input.orgId, input.assessmentId, [...input.reviewIds]],
  );

  const persistedIds = new Set(inserted.rows.map((row) => row.review_id));
  if (persistedIds.size !== input.reviewIds.length) {
    throw new ValidationError(
      'Linked document reviews must belong to this organisation and assessment.',
    );
  }
  return input.reviewIds.filter((id) => persistedIds.has(id));
}

export async function listAssessmentAiSystems(
  query: DbQuery,
  input: { orgId: string; assessmentId: string },
): Promise<AiSystemRecord[]> {
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId)) {
    return [];
  }

  try {
    const systemsRes = await query<AiSystemDbRow>(
      `SELECT id, org_id, assessment_id, name, vendor, model_or_platform,
              deployment_status, risk_tier, owner_name, owner_email,
              data_classification, uses_adm_app17, purpose_summary,
              last_reviewed_at, created_at, updated_at
       FROM ai_systems
       WHERE assessment_id = $1 AND org_id = $2
       ORDER BY updated_at DESC
       LIMIT 250`,
      [input.assessmentId, input.orgId],
    );

    if (systemsRes.rows.length === 0) return [];

    const systemIds = systemsRes.rows.map((row) => row.id);
    const obligationsRes = await query<{ system_id: string; obligation_id: string }>(
      `SELECT system_id, obligation_id
       FROM ai_system_obligations
       WHERE assessment_id = $1 AND org_id = $2 AND system_id = ANY($3::uuid[])
       ORDER BY created_at ASC, obligation_id ASC`,
      [input.assessmentId, input.orgId, systemIds],
    );

    const reviewsRes = await query<{ system_id: string; review_id: string }>(
      `SELECT system_id, review_id
       FROM ai_system_reviews
       WHERE assessment_id = $1 AND org_id = $2 AND system_id = ANY($3::uuid[])
       ORDER BY created_at ASC, review_id ASC`,
      [input.assessmentId, input.orgId, systemIds],
    );

    const obligationsBySystemId = new Map<string, string[]>();
    for (const row of obligationsRes.rows) {
      const bucket = obligationsBySystemId.get(row.system_id);
      if (bucket) {
        bucket.push(row.obligation_id);
      } else {
        obligationsBySystemId.set(row.system_id, [row.obligation_id]);
      }
    }

    const reviewsBySystemId = new Map<string, string[]>();
    for (const row of reviewsRes.rows) {
      const bucket = reviewsBySystemId.get(row.system_id);
      if (bucket) {
        bucket.push(row.review_id);
      } else {
        reviewsBySystemId.set(row.system_id, [row.review_id]);
      }
    }

    return sortAiSystems(
      systemsRes.rows.map((row) =>
        mapAiSystemRow(
          row,
          obligationsBySystemId.get(row.id) ?? [],
          reviewsBySystemId.get(row.id) ?? [],
        ),
      ),
    );
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

export async function listOrgAiSystemsSummary(
  query: DbQuery,
  input: { orgId: string },
): Promise<OrgAiSystemSummaryRecord[]> {
  if (!isUuid(input.orgId)) return [];

  try {
    const res = await query<AiSystemDbRow>(
      `SELECT id, org_id, assessment_id, name, vendor, model_or_platform,
              deployment_status, risk_tier, owner_name, owner_email,
              data_classification, uses_adm_app17, purpose_summary,
              last_reviewed_at, created_at, updated_at
       FROM ai_systems
       WHERE org_id = $1
       ORDER BY updated_at DESC
       LIMIT 500`,
      [input.orgId],
    );

    return res.rows.map((row) => ({
      id: row.id,
      orgId: row.org_id,
      assessmentId: row.assessment_id,
      name: row.name,
      vendor: row.vendor ?? '',
      modelOrPlatform: row.model_or_platform ?? '',
      deploymentStatus: isAiSystemDeploymentStatus(row.deployment_status)
        ? row.deployment_status
        : 'planned',
      riskTier: isAiSystemRiskTier(row.risk_tier) ? row.risk_tier : 'medium',
      ownerName: row.owner_name ?? '',
      ownerEmail: row.owner_email ?? '',
      dataClassification: isAiSystemDataClassification(row.data_classification)
        ? row.data_classification
        : 'internal',
      usesAdmApp17: Boolean(row.uses_adm_app17),
      lastReviewedAt: row.last_reviewed_at
        ? new Date(row.last_reviewed_at).toISOString()
        : null,
      updatedAt: new Date(row.updated_at).toISOString(),
    }));
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

export async function createAiSystem(
  query: DbQuery,
  input: CreateAiSystemStoreInput,
): Promise<AiSystemRecord | null> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(403, 'Contributor role or higher is required to register AI systems.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId)) {
    return null;
  }
  if (!isUuid(input.actorUserId)) {
    throw new ValidationError('Invalid actor user identifier.');
  }

  const name = validateSystemName(input.name);
  const vendor = validateVendor(input.vendor);
  const modelOrPlatform = validateModelOrPlatform(input.modelOrPlatform);
  const deploymentStatus = validateDeploymentStatus(input.deploymentStatus);
  const riskTier = validateRiskTier(input.riskTier);
  const ownerName = validateOwnerName(input.ownerName);
  const ownerEmail = validateOwnerEmail(input.ownerEmail);
  const dataClassification = validateDataClassification(input.dataClassification);
  const usesAdmApp17 = validateUsesAdmApp17(input.usesAdmApp17);
  const purposeSummary = validatePurposeSummary(input.purposeSummary);
  const lastReviewedAt = validateLastReviewedAt(input.lastReviewedAt);
  const linkedObligationIds = validateLinkedObligationIds(input.linkedObligationIds);
  const linkedReviewIds = validateLinkedReviewIds(input.linkedReviewIds);

  const assessmentRes = await query<{ id: string; status: string }>(
    `SELECT id, status
     FROM assessments
     WHERE id = $1 AND org_id = $2
     FOR SHARE`,
    [input.assessmentId, input.orgId],
  );
  const assessment = assessmentRes.rows[0];
  if (!assessment) return null;
  assertAssessmentWritable(assessment.status);

  const nowIso = new Date().toISOString();
  const insertedRes = await query<AiSystemDbRow>(
    `INSERT INTO ai_systems (
       org_id, assessment_id, name, vendor, model_or_platform,
       deployment_status, risk_tier, owner_name, owner_email,
       data_classification, uses_adm_app17, purpose_summary,
       last_reviewed_at, created_by, updated_by, created_at, updated_at
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
       $13::timestamptz, $14, $14, $15::timestamptz, $15::timestamptz
     )
     RETURNING id, org_id, assessment_id, name, vendor, model_or_platform,
               deployment_status, risk_tier, owner_name, owner_email,
               data_classification, uses_adm_app17, purpose_summary,
               last_reviewed_at, created_at, updated_at`,
    [
      input.orgId,
      input.assessmentId,
      name,
      vendor,
      modelOrPlatform,
      deploymentStatus,
      riskTier,
      ownerName,
      ownerEmail,
      dataClassification,
      usesAdmApp17,
      purposeSummary,
      lastReviewedAt,
      input.actorUserId,
      nowIso,
    ],
  );
  const savedRow = insertedRes.rows[0];

  const persistedObligations = await replaceSystemObligations(query, {
    systemId: savedRow.id,
    orgId: input.orgId,
    assessmentId: input.assessmentId,
    obligationIds: linkedObligationIds,
  });

  const persistedReviews = await replaceSystemReviews(query, {
    systemId: savedRow.id,
    orgId: input.orgId,
    assessmentId: input.assessmentId,
    reviewIds: linkedReviewIds,
  });

  await query(
    `UPDATE assessments SET updated_at = $3::timestamptz WHERE id = $1 AND org_id = $2`,
    [input.assessmentId, input.orgId, nowIso],
  );

  return mapAiSystemRow(savedRow, persistedObligations, persistedReviews);
}

export async function updateAiSystem(
  query: DbQuery,
  input: UpdateAiSystemStoreInput,
): Promise<AiSystemRecord | null> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(403, 'Contributor role or higher is required to update AI systems.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId) || !isUuid(input.systemId)) {
    return null;
  }
  if (!isUuid(input.actorUserId)) {
    throw new ValidationError('Invalid actor user identifier.');
  }

  const nextName =
    input.patch.name !== undefined ? validateSystemName(input.patch.name) : undefined;
  const nextVendor =
    input.patch.vendor !== undefined ? validateVendor(input.patch.vendor) : undefined;
  const nextModelOrPlatform =
    input.patch.modelOrPlatform !== undefined
      ? validateModelOrPlatform(input.patch.modelOrPlatform)
      : undefined;
  const nextDeploymentStatus =
    input.patch.deploymentStatus !== undefined
      ? validateDeploymentStatus(input.patch.deploymentStatus)
      : undefined;
  const nextRiskTier =
    input.patch.riskTier !== undefined ? validateRiskTier(input.patch.riskTier) : undefined;
  const nextOwnerName =
    input.patch.ownerName !== undefined
      ? validateOwnerName(input.patch.ownerName)
      : undefined;
  const nextOwnerEmail =
    input.patch.ownerEmail !== undefined
      ? validateOwnerEmail(input.patch.ownerEmail)
      : undefined;
  const nextDataClassification =
    input.patch.dataClassification !== undefined
      ? validateDataClassification(input.patch.dataClassification)
      : undefined;
  const nextUsesAdmApp17 =
    input.patch.usesAdmApp17 !== undefined
      ? validateUsesAdmApp17(input.patch.usesAdmApp17)
      : undefined;
  const nextPurposeSummary =
    input.patch.purposeSummary !== undefined
      ? validatePurposeSummary(input.patch.purposeSummary)
      : undefined;
  const nextLastReviewedAt =
    input.patch.lastReviewedAt !== undefined
      ? validateLastReviewedAt(input.patch.lastReviewedAt)
      : undefined;
  const nextLinkedObligationIds =
    input.patch.linkedObligationIds !== undefined
      ? validateLinkedObligationIds(input.patch.linkedObligationIds)
      : undefined;
  const nextLinkedReviewIds =
    input.patch.linkedReviewIds !== undefined
      ? validateLinkedReviewIds(input.patch.linkedReviewIds)
      : undefined;

  const existingRes = await query<AiSystemDbRow & { assessment_status: string }>(
    `SELECT s.id, s.org_id, s.assessment_id, s.name, s.vendor, s.model_or_platform,
            s.deployment_status, s.risk_tier, s.owner_name, s.owner_email,
            s.data_classification, s.uses_adm_app17, s.purpose_summary,
            s.last_reviewed_at, s.created_at, s.updated_at,
            a.status AS assessment_status
     FROM ai_systems s
     JOIN assessments a
       ON a.id = s.assessment_id AND a.org_id = s.org_id
     WHERE s.id = $1 AND s.assessment_id = $2 AND s.org_id = $3
     FOR SHARE OF a`,
    [input.systemId, input.assessmentId, input.orgId],
  );
  const existing = existingRes.rows[0];
  if (!existing) return null;
  assertAssessmentWritable(existing.assessment_status);

  const nowIso = new Date().toISOString();
  const updatedRes = await query<AiSystemDbRow>(
    `UPDATE ai_systems
     SET name = $4,
         vendor = $5,
         model_or_platform = $6,
         deployment_status = $7,
         risk_tier = $8,
         owner_name = $9,
         owner_email = $10,
         data_classification = $11,
         uses_adm_app17 = $12,
         purpose_summary = $13,
         last_reviewed_at = $14::timestamptz,
         updated_by = $15,
         updated_at = $16::timestamptz
     WHERE id = $1 AND assessment_id = $2 AND org_id = $3
     RETURNING id, org_id, assessment_id, name, vendor, model_or_platform,
               deployment_status, risk_tier, owner_name, owner_email,
               data_classification, uses_adm_app17, purpose_summary,
               last_reviewed_at, created_at, updated_at`,
    [
      input.systemId,
      input.assessmentId,
      input.orgId,
      nextName ?? existing.name,
      nextVendor ?? existing.vendor,
      nextModelOrPlatform ?? existing.model_or_platform,
      nextDeploymentStatus ?? existing.deployment_status,
      nextRiskTier ?? existing.risk_tier,
      nextOwnerName ?? existing.owner_name,
      nextOwnerEmail ?? existing.owner_email,
      nextDataClassification ?? existing.data_classification,
      nextUsesAdmApp17 ?? existing.uses_adm_app17,
      nextPurposeSummary ?? existing.purpose_summary,
      nextLastReviewedAt !== undefined ? nextLastReviewedAt : existing.last_reviewed_at,
      input.actorUserId,
      nowIso,
    ],
  );
  const saved = updatedRes.rows[0];
  if (!saved) return null;

  let persistedObligations: string[];
  if (nextLinkedObligationIds !== undefined) {
    persistedObligations = await replaceSystemObligations(query, {
      systemId: saved.id,
      orgId: input.orgId,
      assessmentId: input.assessmentId,
      obligationIds: nextLinkedObligationIds,
    });
  } else {
    const obligationsRes = await query<{ obligation_id: string }>(
      `SELECT obligation_id
       FROM ai_system_obligations
       WHERE system_id = $1 AND assessment_id = $2 AND org_id = $3
       ORDER BY created_at ASC, obligation_id ASC`,
      [saved.id, input.assessmentId, input.orgId],
    );
    persistedObligations = obligationsRes.rows.map((row) => row.obligation_id);
  }

  let persistedReviews: string[];
  if (nextLinkedReviewIds !== undefined) {
    persistedReviews = await replaceSystemReviews(query, {
      systemId: saved.id,
      orgId: input.orgId,
      assessmentId: input.assessmentId,
      reviewIds: nextLinkedReviewIds,
    });
  } else {
    const reviewsRes = await query<{ review_id: string }>(
      `SELECT review_id
       FROM ai_system_reviews
       WHERE system_id = $1 AND assessment_id = $2 AND org_id = $3
       ORDER BY created_at ASC, review_id ASC`,
      [saved.id, input.assessmentId, input.orgId],
    );
    persistedReviews = reviewsRes.rows.map((row) => row.review_id);
  }

  await query(
    `UPDATE assessments SET updated_at = $3::timestamptz WHERE id = $1 AND org_id = $2`,
    [input.assessmentId, input.orgId, nowIso],
  );

  return mapAiSystemRow(saved, persistedObligations, persistedReviews);
}

export async function deleteAiSystem(
  query: DbQuery,
  input: DeleteAiSystemStoreInput,
): Promise<boolean> {
  if (!hasMinimumRole(input.actorRole, 'auditor')) {
    throw new AuthError(403, 'Auditor or owner role is required to delete AI systems.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId) || !isUuid(input.systemId)) {
    return false;
  }

  const existingRes = await query<{ id: string; assessment_status: string }>(
    `SELECT s.id, a.status AS assessment_status
     FROM ai_systems s
     JOIN assessments a
       ON a.id = s.assessment_id AND a.org_id = s.org_id
     WHERE s.id = $1 AND s.assessment_id = $2 AND s.org_id = $3
     FOR SHARE OF a`,
    [input.systemId, input.assessmentId, input.orgId],
  );
  const existing = existingRes.rows[0];
  if (!existing) return false;
  assertAssessmentWritable(existing.assessment_status);

  const deleted = await query<{ id: string }>(
    `DELETE FROM ai_systems
     WHERE id = $1 AND assessment_id = $2 AND org_id = $3
     RETURNING id`,
    [input.systemId, input.assessmentId, input.orgId],
  );
  const removed = (deleted.rowCount ?? deleted.rows.length) > 0;
  if (removed) {
    await query(
      `UPDATE assessments SET updated_at = now() WHERE id = $1 AND org_id = $2`,
      [input.assessmentId, input.orgId],
    );
  }
  return removed;
}

export async function countImpactedAiSystemsForOrgDrift(
  query: DbQuery,
  input: {
    orgId: string;
    policyIds: readonly string[];
    assessmentId?: string;
  },
): Promise<OrgDriftSystemImpactSummary> {
  const empty: OrgDriftSystemImpactSummary = {
    impactedSystemCount: 0,
    impactedSystemNames: [],
    byPolicyId: {},
  };

  if (!isUuid(input.orgId)) return empty;
  const uniquePolicyIds = Array.from(
    new Set(input.policyIds.map((id) => id.trim()).filter(Boolean)),
  );
  if (uniquePolicyIds.length === 0) return empty;
  if (input.assessmentId !== undefined && !isUuid(input.assessmentId)) {
    return empty;
  }

  try {
    const params: unknown[] = [input.orgId, uniquePolicyIds];
    const assessmentFilter = input.assessmentId
      ? (() => {
          params.push(input.assessmentId);
          return ' AND s.assessment_id = $3';
        })()
      : '';

    const res = await query<{
      system_id: string;
      system_name: string;
      policy_id: string;
    }>(
      `SELECT DISTINCT s.id AS system_id, s.name AS system_name, r.policy_id
       FROM ai_systems s
       JOIN assessments a
         ON a.id = s.assessment_id AND a.org_id = s.org_id
       JOIN ai_system_obligations so
         ON so.system_id = s.id AND so.assessment_id = s.assessment_id AND so.org_id = s.org_id
       JOIN obligation_responses r
         ON r.assessment_id = so.assessment_id
        AND r.org_id = so.org_id
        AND r.obligation_id = so.obligation_id
       WHERE s.org_id = $1
         AND a.status = 'active'
         AND s.deployment_status <> 'retired'
         AND r.policy_id = ANY($2::text[])${assessmentFilter}
       ORDER BY s.name ASC, r.policy_id ASC`,
      params,
    );

    const overallSystems = new Map<string, string>();
    const policyBuckets = new Map<string, Map<string, string>>();

    for (const row of res.rows) {
      overallSystems.set(row.system_id, row.system_name);
      let bucket = policyBuckets.get(row.policy_id);
      if (!bucket) {
        bucket = new Map<string, string>();
        policyBuckets.set(row.policy_id, bucket);
      }
      bucket.set(row.system_id, row.system_name);
    }

    const byPolicyId: Record<string, { count: number; systemNames: string[] }> = {};
    for (const [policyId, systemsMap] of policyBuckets.entries()) {
      const systemNames = Array.from(systemsMap.values()).sort((a, b) =>
        a.localeCompare(b, 'en'),
      );
      byPolicyId[policyId] = {
        count: systemsMap.size,
        systemNames,
      };
    }

    const impactedSystemNames = Array.from(overallSystems.values()).sort((a, b) =>
      a.localeCompare(b, 'en'),
    );

    return {
      impactedSystemCount: overallSystems.size,
      impactedSystemNames,
      byPolicyId,
    };
  } catch (error) {
    if (isUndefinedTableError(error)) return empty;
    throw error;
  }
}
