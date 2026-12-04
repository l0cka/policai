import { AuthError, hasMinimumRole, type OrgRole } from './auth';
import type { DbQuery } from './db';
import { ValidationError } from './errors';
import {
  computeReviewSummaryCounts,
  getReviewSeverityOrder,
  isDocumentSourceFormat,
  isFindingDisposition,
  isReviewDocumentType,
  isReviewSearchMode,
  isReviewSeverity,
  type DocumentReviewFindingRecord,
  type DocumentReviewRecord,
  type DocumentSourceFormat,
  type FindingDisposition,
  type FindingSourceKind,
  type OrgCustomRule,
  type ReviewDocumentType,
  type ReviewFindingDraft,
  type ReviewSearchMode,
  type ReviewSeverity,
  type ReviewSummaryCounts,
} from './review-types';
import { isRemediationPriority, type RemediationPriority } from './taxonomy';
import {
  assertAssessmentWritable,
  isUuid,
  requiresAuditorForStatusTransition,
  type AttestationEventRecord,
  type EvidenceLink,
  type ObligationResponseRecord,
  type ReadinessStatus,
} from './workspace';

const PG_UNDEFINED_TABLE = '42P01';

function isUndefinedTableError(error: unknown): boolean {
  return (error as { code?: string } | null | undefined)?.code === PG_UNDEFINED_TABLE;
}

interface OrgCustomRuleDbRow {
  id: string;
  org_id: string;
  title: string;
  category: string;
  requirement_text: string;
  keywords: string[] | null;
  severity: ReviewSeverity;
  enabled: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface DocumentReviewDbRow {
  id: string;
  org_id: string;
  assessment_id: string;
  document_name: string;
  document_type: ReviewDocumentType;
  source_format: DocumentSourceFormat;
  document_hash: string;
  word_count: number;
  paragraph_count: number;
  search_mode: ReviewSearchMode;
  summary_counts_json: Partial<ReviewSummaryCounts> | null;
  created_by: string | null;
  created_by_email?: string | null;
  created_at: string;
}

interface DocumentReviewFindingDbRow {
  id: string;
  org_id: string;
  review_id: string;
  assessment_id: string;
  severity: ReviewSeverity;
  disposition: FindingDisposition;
  disposition_note: string | null;
  source_kind: FindingSourceKind;
  title: string;
  rationale: string;
  matched_excerpt: string | null;
  paragraph_number: number | null;
  policy_id: string | null;
  policy_title: string | null;
  obligation_id: string | null;
  custom_rule_id: string | null;
  source_quote: string | null;
  source_locator: string | null;
  source_url: string | null;
  source_content_hash: string | null;
  suggested_action: string | null;
  linked_response_id: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

interface RoutedObligationResponseDbRow {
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

function mapCustomRuleRow(row: OrgCustomRuleDbRow): OrgCustomRule {
  return {
    id: row.id,
    orgId: row.org_id,
    title: row.title,
    category: row.category,
    requirementText: row.requirement_text,
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    severity: isReviewSeverity(row.severity) ? row.severity : 'attention_required',
    enabled: Boolean(row.enabled),
    createdBy: row.created_by,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapFindingRow(row: DocumentReviewFindingDbRow): DocumentReviewFindingRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    reviewId: row.review_id,
    assessmentId: row.assessment_id,
    severity: isReviewSeverity(row.severity) ? row.severity : 'review_recommended',
    disposition: isFindingDisposition(row.disposition) ? row.disposition : 'open',
    dispositionNote: row.disposition_note ?? '',
    sourceKind: row.source_kind,
    title: row.title,
    rationale: row.rationale,
    matchedExcerpt: row.matched_excerpt ?? '',
    paragraphNumber:
      typeof row.paragraph_number === 'number' ? row.paragraph_number : null,
    policyId: row.policy_id,
    policyTitle: row.policy_title,
    obligationId: row.obligation_id,
    customRuleId: row.custom_rule_id,
    sourceQuote: row.source_quote ?? '',
    sourceLocator: row.source_locator ?? '',
    sourceUrl: row.source_url ?? '',
    sourceContentHash: row.source_content_hash ?? '',
    suggestedAction: row.suggested_action ?? '',
    linkedResponseId: row.linked_response_id,
    updatedBy: row.updated_by,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapRoutedResponseRow(
  row: RoutedObligationResponseDbRow,
): ObligationResponseRecord {
  const priority = isRemediationPriority(row.priority) ? row.priority : 'medium';
  return {
    id: row.id,
    orgId: row.org_id,
    assessmentId: row.assessment_id,
    policyId: row.policy_id,
    obligationId: row.obligation_id,
    readinessStatus: row.readiness_status,
    controlRef: row.control_ref ?? null,
    priority,
    remediationPlan: row.remediation_plan ?? '',
    ownerName: row.owner_name,
    controlNotes: row.control_notes ?? '',
    evidenceLinks: Array.isArray(row.evidence_links) ? row.evidence_links : [],
    dueDate: row.due_date ? String(row.due_date).slice(0, 10) : null,
    pinnedPolicyRevisionHash: row.pinned_policy_revision_hash,
    pinnedSourceContentHash: row.pinned_source_content_hash,
    attestedBy: row.attested_by,
    attestedByEmail: row.attested_by_email ?? null,
    attestedAt: row.attested_at ? new Date(row.attested_at).toISOString() : null,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function validateRuleTitle(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 3 || trimmed.length > 160) {
    throw new ValidationError('Rule title must be between 3 and 160 characters.');
  }
  return trimmed;
}

function validateRuleCategory(value: string | undefined): string {
  const trimmed = (value ?? 'internal_policy').trim();
  if (trimmed.length < 1 || trimmed.length > 60) {
    throw new ValidationError('Rule category must be between 1 and 60 characters.');
  }
  return trimmed;
}

function validateRuleRequirementText(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 10 || trimmed.length > 2000) {
    throw new ValidationError('Rule requirement text must be between 10 and 2000 characters.');
  }
  return trimmed;
}

function normalizeRuleKeywords(keywords: readonly string[] | undefined): string[] {
  if (!keywords) return [];
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const raw of keywords) {
    const trimmed = String(raw).trim().slice(0, 60);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(trimmed);
    if (normalized.length >= 25) break;
  }
  return normalized;
}

function validateRuleSeverity(value: unknown): ReviewSeverity {
  if (value === undefined) return 'attention_required';
  if (!isReviewSeverity(value)) {
    throw new ValidationError(
      'Rule severity must be attention_required, review_recommended, or addressed_in_draft.',
    );
  }
  return value;
}

function sortFindingRecords(
  findings: DocumentReviewFindingRecord[],
): DocumentReviewFindingRecord[] {
  return [...findings].sort((a, b) => {
    const severityDiff =
      getReviewSeverityOrder(a.severity) - getReviewSeverityOrder(b.severity);
    if (severityDiff !== 0) return severityDiff;
    const paraA = a.paragraphNumber ?? Number.MAX_SAFE_INTEGER;
    const paraB = b.paragraphNumber ?? Number.MAX_SAFE_INTEGER;
    if (paraA !== paraB) return paraA - paraB;
    return a.title.localeCompare(b.title, 'en');
  });
}

function mergeRemediationPlan(existingPlan: string, addition: string): string {
  const current = existingPlan.trim();
  const entry = addition.trim();
  if (!current) return entry.slice(0, 2000);
  if (current.includes(entry)) return current.slice(0, 2000);
  return `${current}\n\n${entry}`.slice(0, 2000);
}

export interface CreateOrgCustomRuleInput {
  orgId: string;
  actorUserId: string;
  actorRole: OrgRole;
  title: string;
  category?: string;
  requirementText: string;
  keywords?: string[];
  severity?: ReviewSeverity;
  enabled?: boolean;
}

export interface UpdateOrgCustomRuleInput {
  orgId: string;
  ruleId: string;
  actorRole: OrgRole;
  patch: {
    title?: string;
    category?: string;
    requirementText?: string;
    keywords?: string[];
    severity?: ReviewSeverity;
    enabled?: boolean;
  };
}

export interface CreateDocumentReviewInput {
  orgId: string;
  assessmentId: string;
  actorUserId: string;
  actorEmail?: string | null;
  actorRole: OrgRole;
  documentName: string;
  documentType?: ReviewDocumentType;
  sourceFormat: DocumentSourceFormat;
  documentHash: string;
  wordCount: number;
  paragraphCount: number;
  searchMode: ReviewSearchMode;
  findings: readonly ReviewFindingDraft[];
}

export interface UpdateFindingDispositionInput {
  orgId: string;
  assessmentId: string;
  reviewId: string;
  findingId: string;
  actorUserId: string;
  actorEmail?: string | null;
  actorRole: OrgRole;
  disposition: FindingDisposition;
  dispositionNote?: string | null;
}

export interface UpdateFindingDispositionResult {
  finding: DocumentReviewFindingRecord;
  summaryCounts: ReviewSummaryCounts;
  routedResponse: ObligationResponseRecord | null;
  attestationEvent: AttestationEventRecord | null;
}

export async function listOrgCustomRules(
  query: DbQuery,
  input: { orgId: string; enabledOnly?: boolean },
): Promise<OrgCustomRule[]> {
  if (!isUuid(input.orgId)) return [];
  const filterEnabled = input.enabledOnly ? ' AND enabled = true' : '';
  try {
    const result = await query<OrgCustomRuleDbRow>(
      `SELECT id, org_id, title, category, requirement_text, keywords, severity,
              enabled, created_by, created_at, updated_at
       FROM org_custom_rules
       WHERE org_id = $1${filterEnabled}
       ORDER BY enabled DESC, updated_at DESC
       LIMIT 200`,
      [input.orgId],
    );
    return result.rows.map(mapCustomRuleRow);
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

export async function createOrgCustomRule(
  query: DbQuery,
  input: CreateOrgCustomRuleInput,
): Promise<OrgCustomRule> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(403, 'Contributor role or higher is required to create custom rules.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.actorUserId)) {
    throw new ValidationError('Invalid organisation or user identifier.');
  }

  const title = validateRuleTitle(input.title);
  const category = validateRuleCategory(input.category);
  const requirementText = validateRuleRequirementText(input.requirementText);
  const keywords = normalizeRuleKeywords(input.keywords);
  const severity = validateRuleSeverity(input.severity);
  const enabled = input.enabled ?? true;
  const nowIso = new Date().toISOString();

  const result = await query<OrgCustomRuleDbRow>(
    `INSERT INTO org_custom_rules (
       org_id, title, category, requirement_text, keywords, severity,
       enabled, created_by, created_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $9::timestamptz)
     RETURNING id, org_id, title, category, requirement_text, keywords, severity,
               enabled, created_by, created_at, updated_at`,
    [
      input.orgId,
      title,
      category,
      requirementText,
      keywords,
      severity,
      enabled,
      input.actorUserId,
      nowIso,
    ],
  );

  return mapCustomRuleRow(result.rows[0]);
}

export async function updateOrgCustomRule(
  query: DbQuery,
  input: UpdateOrgCustomRuleInput,
): Promise<OrgCustomRule | null> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(403, 'Contributor role or higher is required to update custom rules.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.ruleId)) {
    return null;
  }

  const existingRes = await query<OrgCustomRuleDbRow>(
    `SELECT id, org_id, title, category, requirement_text, keywords, severity,
            enabled, created_by, created_at, updated_at
     FROM org_custom_rules
     WHERE id = $1 AND org_id = $2`,
    [input.ruleId, input.orgId],
  );
  const existing = existingRes.rows[0];
  if (!existing) return null;

  const nextTitle =
    input.patch.title !== undefined ? validateRuleTitle(input.patch.title) : existing.title;
  const nextCategory =
    input.patch.category !== undefined
      ? validateRuleCategory(input.patch.category)
      : existing.category;
  const nextRequirement =
    input.patch.requirementText !== undefined
      ? validateRuleRequirementText(input.patch.requirementText)
      : existing.requirement_text;
  const nextKeywords =
    input.patch.keywords !== undefined
      ? normalizeRuleKeywords(input.patch.keywords)
      : (existing.keywords ?? []);
  const nextSeverity =
    input.patch.severity !== undefined
      ? validateRuleSeverity(input.patch.severity)
      : existing.severity;
  const nextEnabled =
    input.patch.enabled !== undefined ? Boolean(input.patch.enabled) : existing.enabled;
  const nowIso = new Date().toISOString();

  const updatedRes = await query<OrgCustomRuleDbRow>(
    `UPDATE org_custom_rules
     SET title = $3,
         category = $4,
         requirement_text = $5,
         keywords = $6,
         severity = $7,
         enabled = $8,
         updated_at = $9::timestamptz
     WHERE id = $1 AND org_id = $2
     RETURNING id, org_id, title, category, requirement_text, keywords, severity,
               enabled, created_by, created_at, updated_at`,
    [
      input.ruleId,
      input.orgId,
      nextTitle,
      nextCategory,
      nextRequirement,
      nextKeywords,
      nextSeverity,
      nextEnabled,
      nowIso,
    ],
  );

  const saved = updatedRes.rows[0];
  return saved ? mapCustomRuleRow(saved) : null;
}

export async function deleteOrgCustomRule(
  query: DbQuery,
  input: { orgId: string; ruleId: string; actorRole: OrgRole },
): Promise<boolean> {
  if (!hasMinimumRole(input.actorRole, 'auditor')) {
    throw new AuthError(403, 'Auditor or owner role is required to delete custom rules.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.ruleId)) {
    return false;
  }

  const deleted = await query<{ id: string }>(
    `DELETE FROM org_custom_rules
     WHERE id = $1 AND org_id = $2
     RETURNING id`,
    [input.ruleId, input.orgId],
  );
  return (deleted.rowCount ?? deleted.rows.length) > 0;
}

export async function listAssessmentReviews(
  query: DbQuery,
  input: { orgId: string; assessmentId: string },
): Promise<DocumentReviewRecord[]> {
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId)) {
    return [];
  }

  try {
    const reviewsRes = await query<DocumentReviewDbRow>(
      `SELECT r.id, r.org_id, r.assessment_id, r.document_name, r.document_type,
              r.source_format, r.document_hash, r.word_count, r.paragraph_count,
              r.search_mode, r.summary_counts_json, r.created_by,
              u.email AS created_by_email, r.created_at
       FROM document_reviews r
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.assessment_id = $1 AND r.org_id = $2
       ORDER BY r.created_at DESC
       LIMIT 50`,
      [input.assessmentId, input.orgId],
    );

    if (reviewsRes.rows.length === 0) return [];

    const reviewIds = reviewsRes.rows.map((row) => row.id);
    const findingsRes = await query<DocumentReviewFindingDbRow>(
      `SELECT id, org_id, review_id, assessment_id, severity, disposition,
              disposition_note, source_kind, title, rationale, matched_excerpt,
              paragraph_number, policy_id, policy_title, obligation_id,
              custom_rule_id, source_quote, source_locator, source_url,
              source_content_hash, suggested_action, linked_response_id,
              updated_by, created_at, updated_at
       FROM document_review_findings
       WHERE assessment_id = $1 AND org_id = $2 AND review_id = ANY($3::uuid[])
       ORDER BY created_at ASC`,
      [input.assessmentId, input.orgId, reviewIds],
    );

    const findingsByReviewId = new Map<string, DocumentReviewFindingRecord[]>();
    for (const row of findingsRes.rows) {
      const mapped = mapFindingRow(row);
      const bucket = findingsByReviewId.get(mapped.reviewId);
      if (bucket) {
        bucket.push(mapped);
      } else {
        findingsByReviewId.set(mapped.reviewId, [mapped]);
      }
    }

    return reviewsRes.rows.map((row) => {
      const findings = sortFindingRecords(findingsByReviewId.get(row.id) ?? []);
      return {
        id: row.id,
        orgId: row.org_id,
        assessmentId: row.assessment_id,
        documentName: row.document_name,
        documentType: isReviewDocumentType(row.document_type)
          ? row.document_type
          : 'internal_policy',
        sourceFormat: isDocumentSourceFormat(row.source_format) ? row.source_format : 'txt',
        documentHash: row.document_hash,
        wordCount: Number(row.word_count ?? 0),
        paragraphCount: Number(row.paragraph_count ?? 0),
        searchMode: isReviewSearchMode(row.search_mode) ? row.search_mode : 'lexical',
        summaryCounts: computeReviewSummaryCounts(findings),
        createdBy: row.created_by,
        createdByEmail: row.created_by_email ?? null,
        createdAt: new Date(row.created_at).toISOString(),
        findings,
      };
    });
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

export async function createDocumentReview(
  query: DbQuery,
  input: CreateDocumentReviewInput,
): Promise<DocumentReviewRecord | null> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(403, 'Contributor role or higher is required to run document reviews.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId)) {
    return null;
  }
  if (!isUuid(input.actorUserId)) {
    throw new ValidationError('Invalid actor user identifier.');
  }

  const documentName = input.documentName.trim();
  if (documentName.length < 1 || documentName.length > 200) {
    throw new ValidationError('Document name must be between 1 and 200 characters.');
  }

  const documentType: ReviewDocumentType = input.documentType ?? 'internal_policy';
  if (!isReviewDocumentType(documentType)) {
    throw new ValidationError('Invalid document type.');
  }
  if (!isDocumentSourceFormat(input.sourceFormat)) {
    throw new ValidationError('Invalid document source format.');
  }
  if (!isReviewSearchMode(input.searchMode)) {
    throw new ValidationError('Invalid review search mode.');
  }
  const documentHash = input.documentHash.trim();
  if (!documentHash || documentHash.length > 128) {
    throw new ValidationError('Invalid document hash.');
  }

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

  const summaryCounts = computeReviewSummaryCounts(input.findings);
  const nowIso = new Date().toISOString();

  const createdReviewRes = await query<DocumentReviewDbRow>(
    `INSERT INTO document_reviews (
       org_id, assessment_id, document_name, document_type, source_format,
       document_hash, word_count, paragraph_count, search_mode,
       summary_counts_json, created_by, created_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12::timestamptz)
     RETURNING id, org_id, assessment_id, document_name, document_type,
               source_format, document_hash, word_count, paragraph_count,
               search_mode, summary_counts_json, created_by, created_at`,
    [
      input.orgId,
      input.assessmentId,
      documentName,
      documentType,
      input.sourceFormat,
      documentHash,
      Math.max(0, Math.floor(input.wordCount)),
      Math.max(0, Math.floor(input.paragraphCount)),
      input.searchMode,
      JSON.stringify(summaryCounts),
      input.actorUserId,
      nowIso,
    ],
  );
  const reviewRow = createdReviewRes.rows[0];

  let persistedFindings: DocumentReviewFindingRecord[] = [];
  if (input.findings.length > 0) {
    const valueTuples: string[] = [];
    const params: unknown[] = [];

    for (const finding of input.findings) {
      const base = params.length;
      const customRuleId =
        finding.customRuleId && isUuid(finding.customRuleId)
          ? finding.customRuleId
          : null;
      params.push(
        input.orgId,
        reviewRow.id,
        input.assessmentId,
        finding.severity,
        'open',
        '',
        finding.sourceKind,
        finding.title.slice(0, 240),
        finding.rationale.slice(0, 2000),
        finding.matchedExcerpt.slice(0, 1000),
        finding.paragraphNumber,
        finding.policyId,
        finding.policyTitle,
        finding.obligationId,
        customRuleId,
        finding.sourceQuote.slice(0, 2000),
        finding.sourceLocator.slice(0, 240),
        finding.sourceUrl.slice(0, 1000),
        finding.sourceContentHash.slice(0, 128),
        finding.suggestedAction.slice(0, 1000),
        nowIso,
      );
      valueTuples.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, $${base + 14}, $${base + 15}, $${base + 16}, $${base + 17}, $${base + 18}, $${base + 19}, $${base + 20}, $${base + 21}::timestamptz, $${base + 21}::timestamptz)`,
      );
    }

    const findingsRes = await query<DocumentReviewFindingDbRow>(
      `INSERT INTO document_review_findings (
         org_id, review_id, assessment_id, severity, disposition, disposition_note,
         source_kind, title, rationale, matched_excerpt, paragraph_number,
         policy_id, policy_title, obligation_id, custom_rule_id, source_quote,
         source_locator, source_url, source_content_hash, suggested_action,
         created_at, updated_at
       )
       VALUES ${valueTuples.join(', ')}
       RETURNING id, org_id, review_id, assessment_id, severity, disposition,
                 disposition_note, source_kind, title, rationale, matched_excerpt,
                 paragraph_number, policy_id, policy_title, obligation_id,
                 custom_rule_id, source_quote, source_locator, source_url,
                 source_content_hash, suggested_action, linked_response_id,
                 updated_by, created_at, updated_at`,
      params,
    );
    persistedFindings = sortFindingRecords(findingsRes.rows.map(mapFindingRow));
  }

  await query(
    `UPDATE assessments SET updated_at = $3::timestamptz WHERE id = $1 AND org_id = $2`,
    [input.assessmentId, input.orgId, nowIso],
  );

  return {
    id: reviewRow.id,
    orgId: reviewRow.org_id,
    assessmentId: reviewRow.assessment_id,
    documentName: reviewRow.document_name,
    documentType: reviewRow.document_type,
    sourceFormat: reviewRow.source_format,
    documentHash: reviewRow.document_hash,
    wordCount: Number(reviewRow.word_count ?? 0),
    paragraphCount: Number(reviewRow.paragraph_count ?? 0),
    searchMode: reviewRow.search_mode,
    summaryCounts: computeReviewSummaryCounts(persistedFindings),
    createdBy: reviewRow.created_by,
    createdByEmail: input.actorEmail ?? null,
    createdAt: new Date(reviewRow.created_at).toISOString(),
    findings: persistedFindings,
  };
}

export async function updateFindingDisposition(
  query: DbQuery,
  input: UpdateFindingDispositionInput,
): Promise<UpdateFindingDispositionResult | null> {
  if (!hasMinimumRole(input.actorRole, 'contributor')) {
    throw new AuthError(
      403,
      'Contributor role or higher is required to update review findings.',
    );
  }
  if (!isFindingDisposition(input.disposition)) {
    throw new ValidationError(
      'Disposition must be open, routed_to_gap, or dismissed_with_note.',
    );
  }

  const rawNote = input.dispositionNote ?? '';
  const dispositionNote = rawNote.trim();
  if (dispositionNote.length > 1000) {
    throw new ValidationError('Disposition note must be 1000 characters or fewer.');
  }

  if (
    !isUuid(input.orgId) ||
    !isUuid(input.assessmentId) ||
    !isUuid(input.reviewId) ||
    !isUuid(input.findingId)
  ) {
    return null;
  }
  if (!isUuid(input.actorUserId)) {
    throw new ValidationError('Invalid actor user identifier.');
  }

  const existingRes = await query<
    DocumentReviewFindingDbRow & {
      assessment_status: string;
      document_name: string;
    }
  >(
    `SELECT f.id, f.org_id, f.review_id, f.assessment_id, f.severity, f.disposition,
            f.disposition_note, f.source_kind, f.title, f.rationale, f.matched_excerpt,
            f.paragraph_number, f.policy_id, f.policy_title, f.obligation_id,
            f.custom_rule_id, f.source_quote, f.source_locator, f.source_url,
            f.source_content_hash, f.suggested_action, f.linked_response_id,
            f.updated_by, f.created_at, f.updated_at,
            a.status AS assessment_status, r.document_name
     FROM document_review_findings f
     JOIN document_reviews r
       ON r.id = f.review_id AND r.assessment_id = f.assessment_id AND r.org_id = f.org_id
     JOIN assessments a
       ON a.id = f.assessment_id AND a.org_id = f.org_id
     WHERE f.id = $1 AND f.review_id = $2 AND f.assessment_id = $3 AND f.org_id = $4
     FOR SHARE OF a`,
    [input.findingId, input.reviewId, input.assessmentId, input.orgId],
  );

  const existing = existingRes.rows[0];
  if (!existing) return null;
  assertAssessmentWritable(existing.assessment_status);

  const nowIso = new Date().toISOString();
  let linkedResponseId = existing.linked_response_id;
  let routedResponse: ObligationResponseRecord | null = null;
  let attestationEvent: AttestationEventRecord | null = null;

  if (
    input.disposition === 'routed_to_gap' &&
    existing.obligation_id &&
    existing.policy_id
  ) {
    const paragraphTag =
      existing.paragraph_number !== null
        ? ` (paragraph ${existing.paragraph_number})`
        : '';
    const planEntry = [
      `Document review (${existing.document_name}${paragraphTag}): ${existing.title}.`,
      dispositionNote || existing.suggested_action || existing.rationale,
    ]
      .filter(Boolean)
      .join(' ');
    const eventNote = (
      dispositionNote ||
      `Routed to Gap Register from document review "${existing.document_name}"${paragraphTag}.`
    ).slice(0, 600);

    const responseLookup = await query<RoutedObligationResponseDbRow>(
      `SELECT r.id, r.org_id, r.assessment_id, r.policy_id, r.obligation_id,
              r.readiness_status, r.control_ref, r.priority, r.remediation_plan,
              r.owner_name, r.control_notes, r.evidence_links, r.due_date,
              r.pinned_policy_revision_hash, r.pinned_source_content_hash,
              r.attested_by, u.email AS attested_by_email, r.attested_at, r.updated_at
       FROM obligation_responses r
       LEFT JOIN users u ON u.id = r.attested_by
       WHERE r.assessment_id = $1
         AND r.org_id = $2
         AND r.policy_id = $3
         AND r.obligation_id = $4
       FOR UPDATE OF r`,
      [input.assessmentId, input.orgId, existing.policy_id, existing.obligation_id],
    );

    const existingResponse = responseLookup.rows[0];
    let savedResponseRow: RoutedObligationResponseDbRow;
    let previousStatus: string | null = null;

    if (existingResponse) {
      if (
        requiresAuditorForStatusTransition(existingResponse.readiness_status, 'gap_identified') &&
        !hasMinimumRole(input.actorRole, 'auditor')
      ) {
        throw new AuthError(
          403,
          'Auditor or owner role is required to record sign-off, alter attested statuses, or clear drift review.',
        );
      }
      previousStatus = existingResponse.readiness_status;
      const currentPriority = isRemediationPriority(existingResponse.priority)
        ? existingResponse.priority
        : 'medium';
      const nextPriority: RemediationPriority =
        existing.severity === 'attention_required' &&
        (currentPriority === 'medium' || currentPriority === 'low')
          ? 'high'
          : currentPriority;
      const nextPlan = mergeRemediationPlan(
        existingResponse.remediation_plan ?? '',
        planEntry,
      );

      const updatedResp = await query<RoutedObligationResponseDbRow>(
        `WITH updated AS (
           UPDATE obligation_responses
           SET readiness_status = 'gap_identified',
               priority = $4,
               remediation_plan = $5,
               updated_at = $6::timestamptz
           WHERE id = $1 AND assessment_id = $2 AND org_id = $3
           RETURNING id, org_id, assessment_id, policy_id, obligation_id,
                     readiness_status, control_ref, priority, remediation_plan,
                     owner_name, control_notes, evidence_links, due_date,
                     pinned_policy_revision_hash, pinned_source_content_hash,
                     attested_by, attested_at, updated_at
         )
         SELECT updated.*, u.email AS attested_by_email
         FROM updated
         LEFT JOIN users u ON u.id = updated.attested_by`,
        [
          existingResponse.id,
          input.assessmentId,
          input.orgId,
          nextPriority,
          nextPlan,
          nowIso,
        ],
      );
      savedResponseRow = updatedResp.rows[0];
    } else {
      const initialPriority: RemediationPriority =
        existing.severity === 'attention_required' ? 'high' : 'medium';
      const sourceHash = existing.source_content_hash ?? '';
      const insertedResp = await query<RoutedObligationResponseDbRow>(
        `INSERT INTO obligation_responses (
           org_id, assessment_id, policy_id, obligation_id, readiness_status,
           priority, remediation_plan, pinned_policy_revision_hash,
           pinned_source_content_hash, updated_at
         )
         VALUES ($1, $2, $3, $4, 'gap_identified', $5, $6, $7, $8, $9::timestamptz)
         ON CONFLICT (assessment_id, obligation_id) DO UPDATE
           SET readiness_status = 'gap_identified',
               priority = EXCLUDED.priority,
               remediation_plan = EXCLUDED.remediation_plan,
               updated_at = EXCLUDED.updated_at
         RETURNING id, org_id, assessment_id, policy_id, obligation_id,
                   readiness_status, control_ref, priority, remediation_plan,
                   owner_name, control_notes, evidence_links, due_date,
                   pinned_policy_revision_hash, pinned_source_content_hash,
                   attested_by, attested_at, updated_at`,
        [
          input.orgId,
          input.assessmentId,
          existing.policy_id,
          existing.obligation_id,
          initialPriority,
          planEntry.slice(0, 2000),
          sourceHash,
          sourceHash,
          nowIso,
        ],
      );
      savedResponseRow = insertedResp.rows[0];
    }

    linkedResponseId = savedResponseRow.id;
    routedResponse = mapRoutedResponseRow(savedResponseRow);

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
           org_id, response_id, actor_user_id, previous_status,
           new_status, note, source_content_hash
         )
         VALUES ($1, $2, $3, $4, 'gap_identified', $5, $6)
         RETURNING id, response_id, actor_user_id, previous_status,
                   new_status, note, source_content_hash, created_at
       )
       SELECT inserted.id, inserted.response_id, u.email AS actor_email,
              inserted.previous_status, inserted.new_status, inserted.note,
              inserted.source_content_hash, inserted.created_at
       FROM inserted
       LEFT JOIN users u ON u.id = inserted.actor_user_id`,
      [
        input.orgId,
        savedResponseRow.id,
        input.actorUserId,
        previousStatus,
        eventNote,
        savedResponseRow.pinned_source_content_hash || existing.source_content_hash || '',
      ],
    );

    const evRow = eventRes.rows[0];
    if (evRow) {
      attestationEvent = {
        id: evRow.id,
        responseId: evRow.response_id,
        obligationId: savedResponseRow.obligation_id,
        policyId: savedResponseRow.policy_id,
        actorEmail: evRow.actor_email ?? input.actorEmail ?? null,
        previousStatus: evRow.previous_status,
        newStatus: evRow.new_status,
        note: evRow.note,
        sourceContentHash: evRow.source_content_hash,
        createdAt: new Date(evRow.created_at).toISOString(),
      };
    }
  }

  const updatedFindingRes = await query<DocumentReviewFindingDbRow>(
    `UPDATE document_review_findings
     SET disposition = $5,
         disposition_note = $6,
         linked_response_id = $7,
         updated_by = $8,
         updated_at = $9::timestamptz
     WHERE id = $1 AND review_id = $2 AND assessment_id = $3 AND org_id = $4
     RETURNING id, org_id, review_id, assessment_id, severity, disposition,
               disposition_note, source_kind, title, rationale, matched_excerpt,
               paragraph_number, policy_id, policy_title, obligation_id,
               custom_rule_id, source_quote, source_locator, source_url,
               source_content_hash, suggested_action, linked_response_id,
               updated_by, created_at, updated_at`,
    [
      input.findingId,
      input.reviewId,
      input.assessmentId,
      input.orgId,
      input.disposition,
      dispositionNote,
      linkedResponseId,
      input.actorUserId,
      nowIso,
    ],
  );

  const finding = mapFindingRow(updatedFindingRes.rows[0]);

  const countsRes = await query<{
    severity: ReviewSeverity;
    disposition: FindingDisposition;
  }>(
    `SELECT severity, disposition
     FROM document_review_findings
     WHERE review_id = $1 AND assessment_id = $2 AND org_id = $3`,
    [input.reviewId, input.assessmentId, input.orgId],
  );

  const summaryCounts = computeReviewSummaryCounts(
    countsRes.rows.length > 0
      ? countsRes.rows
      : [{ severity: finding.severity, disposition: finding.disposition }],
  );

  await query(
    `UPDATE document_reviews
     SET summary_counts_json = $4::jsonb
     WHERE id = $1 AND assessment_id = $2 AND org_id = $3`,
    [input.reviewId, input.assessmentId, input.orgId, JSON.stringify(summaryCounts)],
  );

  await query(
    `UPDATE assessments SET updated_at = $3::timestamptz WHERE id = $1 AND org_id = $2`,
    [input.assessmentId, input.orgId, nowIso],
  );

  return {
    finding,
    summaryCounts,
    routedResponse,
    attestationEvent,
  };
}

export async function routeFindingToGap(
  query: DbQuery,
  input: Omit<UpdateFindingDispositionInput, 'disposition'>,
): Promise<UpdateFindingDispositionResult | null> {
  return updateFindingDisposition(query, {
    ...input,
    disposition: 'routed_to_gap',
  });
}
