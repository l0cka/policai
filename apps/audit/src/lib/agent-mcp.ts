import {
  countImpactedAiSystemsForOrgDrift,
  listAssessmentAiSystems,
  listOrgAiSystemsSummary,
} from './ai-systems-store';
import {
  isAiSystemRiskTier,
  type AiSystemRiskTier,
} from './ai-systems-types';
import {
  API_UPGRADE_URL,
  assertAgentAllowedGapStatus,
  assertBearerScope,
  assertOrgApiQuota,
  recordApiUsageEvent,
  type ApiKeyAuthContext,
  type ApiKeyScope,
  type ApiUsageMetric,
} from './api-keys';
import { AuthError } from './auth';
import {
  selectPackScope,
  type AuditCatalog,
  type AuditCatalogPolicy,
  type AuditObligation,
  type AuditPolicyChunkDiff,
} from './catalog';
import type { DbQuery } from './db';
import { extractDocumentFromText } from './document-extract';
import { ConflictError, QuotaExceededError, ValidationError } from './errors';
import {
  buildAuditPackDocument,
  NON_LEGAL_ADVICE_NOTICE,
  renderAuditPackJson,
  renderAuditPackMarkdown,
  type ExportResponseOverlay,
  type ExportView,
} from './export-pack';
import {
  queryPrivateSemanticClauses,
  resolveCloudflareSemanticEnv,
  type PrivateSemanticEnv,
} from './private-semantic-search';
import { buildClauseSearchQueries, reviewDocument } from './review-engine';
import {
  createDocumentReview,
  listOrgCustomRules,
  routeFindingToGap,
} from './review-store';
import {
  computeReviewSummaryCounts,
  isReviewDocumentType,
  type ClauseSearchHit,
  type DocumentReviewFindingRecord,
  type DocumentReviewRecord,
  type ReviewDocumentType,
  type ReviewSearchMode,
} from './review-types';
import { isRemediationPriority, type RemediationPriority } from './taxonomy';
import {
  assertAssessmentWritable,
  getOrgAssessmentDetail,
  isReadinessStatus,
  isUuid,
  listOrgAssessments,
  type ReadinessStatus,
} from './workspace';

export const MCP_PROTOCOL_VERSION = '2025-06-18';

export const MCP_SERVER_INFO = {
  name: 'policai-audit',
  version: '1.0.0',
} as const;

export const TRIAGE_BOUNDARY_NOTICE =
  'Automated triage prompts for human review only; not a legal or compliance determination.';

export const GAP_ESCALATION_GUARDRAIL_NOTE =
  'Escalated to gap_identified only. Human auditor or owner sign-off is required for evidence_recorded or not_applicable_documented attestations.';

export interface McpToolDefinition {
  name: string;
  description: string;
  requiredScope: ApiKeyScope;
  metric: ApiUsageMetric;
  requiresContributor: boolean;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'audit_list_assessments',
    description:
      'List organisation audit assessments with obligation counts, open gaps, and unacknowledged drift counts.',
    requiredScope: 'read:assessments',
    metric: 'mcp_call',
    requiresContributor: false,
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['active', 'archived', 'all'],
          description: 'Filter assessments by lifecycle status.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'audit_get_obligations',
    description:
      'Retrieve scoped obligations for an organisation assessment with verbatim source quotes, pinpoints, SHA-256 provenance, and human-owned readiness status.',
    requiredScope: 'read:assessments',
    metric: 'mcp_call',
    requiresContributor: false,
    inputSchema: {
      type: 'object',
      required: ['assessmentId'],
      properties: {
        assessmentId: { type: 'string', format: 'uuid' },
        readinessStatus: {
          type: 'string',
          enum: [
            'not_assessed',
            'evidence_recorded',
            'gap_identified',
            'not_applicable_documented',
            'drift_review_required',
          ],
        },
        policyId: { type: 'string' },
        priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
        limit: { type: 'integer', minimum: 1, maximum: 250 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'audit_search_clauses_private',
    description:
      'Run private semantic clause search across scoped Australian AI policy instruments using in-account Cloudflare bindings with zero outbound HTTP calls.',
    requiredScope: 'read:clauses',
    metric: 'clause_search',
    requiresContributor: false,
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', minLength: 2, maxLength: 512 },
        assessmentId: { type: 'string', format: 'uuid' },
        policyIds: { type: 'array', items: { type: 'string' }, maxItems: 50 },
        maxResults: { type: 'integer', minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'audit_triage_document',
    description:
      'Run private lexical, semantic, and organisation custom-rule triage against a draft policy or document with zero outbound fetches of customer text. Contributor key required.',
    requiredScope: 'write:reviews',
    metric: 'doc_triage',
    requiresContributor: true,
    inputSchema: {
      type: 'object',
      required: ['assessmentId', 'content'],
      properties: {
        assessmentId: { type: 'string', format: 'uuid' },
        title: { type: 'string', maxLength: 200 },
        documentName: { type: 'string', maxLength: 200 },
        documentType: {
          type: 'string',
          enum: [
            'internal_policy',
            'vendor_dpa',
            'court_submission',
            'ai_impact_assessment',
            'other',
          ],
        },
        content: { type: 'string', minLength: 1 },
        sourceFormat: { type: 'string', enum: ['txt', 'md'] },
        persist: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'audit_list_drift_events',
    description:
      'List regulatory drift events detected for the organisation, including previous and new SHA-256 hashes and section-level clause diff summaries.',
    requiredScope: 'read:drift',
    metric: 'mcp_call',
    requiresContributor: false,
    inputSchema: {
      type: 'object',
      properties: {
        assessmentId: { type: 'string', format: 'uuid' },
        unacknowledgedOnly: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 200 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'audit_list_ai_systems',
    description:
      'List registered AI systems and vendors for the organisation with APP 1.7 automated decision-making flags and regulatory drift impact.',
    requiredScope: 'read:systems',
    metric: 'mcp_call',
    requiresContributor: false,
    inputSchema: {
      type: 'object',
      properties: {
        assessmentId: { type: 'string', format: 'uuid' },
        riskTier: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
        usesAdmApp17: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'audit_route_finding_to_gap',
    description:
      'Escalate a document review finding to gap_identified in the Gap Register. Strictly refuses formal evidence_recorded or not_applicable_documented attestations. Contributor key required.',
    requiredScope: 'write:gaps',
    metric: 'mcp_call',
    requiresContributor: true,
    inputSchema: {
      type: 'object',
      required: ['assessmentId', 'reviewId', 'findingId'],
      properties: {
        assessmentId: { type: 'string', format: 'uuid' },
        reviewId: { type: 'string', format: 'uuid' },
        findingId: { type: 'string', format: 'uuid' },
        rationaleNote: { type: 'string', maxLength: 1000 },
        targetStatus: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'audit_export_pack',
    description:
      'Export an organisation assessment readiness pack as structured JSON or Markdown with verbatim source quotes and SHA-256 provenance.',
    requiredScope: 'read:assessments',
    metric: 'mcp_call',
    requiresContributor: false,
    inputSchema: {
      type: 'object',
      required: ['assessmentId'],
      properties: {
        assessmentId: { type: 'string', format: 'uuid' },
        format: { type: 'string', enum: ['json', 'markdown', 'md'] },
        view: { type: 'string', enum: ['full', 'executive', 'gaps', 'summary'] },
      },
      additionalProperties: false,
    },
  },
];

const TOOL_BY_NAME = new Map<string, McpToolDefinition>(
  MCP_TOOLS.map((tool) => [tool.name, tool]),
);

export interface OrgDriftEventItem {
  id: string;
  assessmentId: string;
  assessmentTitle: string;
  policyId: string;
  previousRevisionHash: string;
  newRevisionHash: string;
  previousSourceHash: string;
  newSourceHash: string;
  affectedObligationCount: number;
  detectedAt: string;
  acknowledgedAt: string | null;
  acknowledgedByEmail: string | null;
  diffSummary: AuditPolicyChunkDiff | null;
  policaiUrl: string;
  workspaceUrl: string;
}

export interface AgentObligationItem {
  responseId: string;
  policyId: string;
  policyTitle: string;
  jurisdiction: string;
  legalForce: string | null;
  obligationId: string;
  domain: string;
  actor: string;
  modality: string;
  action: string;
  conditions: string[];
  exceptions: string[];
  locator: string;
  verbatimQuote: string;
  sourceUrl: string;
  sourceContentHash: string;
  pinnedPolicyRevisionHash: string;
  pinnedSourceContentHash: string;
  readinessStatus: ReadinessStatus;
  priority: RemediationPriority;
  controlRef: string | null;
  ownerName: string | null;
  dueDate: string | null;
  remediationPlan: string;
  controlNotes: string;
  attestedByEmail: string | null;
  attestedAt: string | null;
  updatedAt: string;
}

export type DbRunner = <T>(fn: (query: DbQuery) => Promise<T>) => Promise<T>;

export interface McpDispatchInput {
  body: unknown;
  auth: ApiKeyAuthContext;
  runQuery: DbRunner;
  runTransaction: DbRunner;
  semanticEnv?: PrivateSemanticEnv | null;
  appOrigin?: string;
  nowMs?: number;
}

export interface McpDispatchResult {
  httpStatus: number;
  body: Record<string, unknown> | null;
}

export async function listOrgDriftEvents(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId?: string;
    unacknowledgedOnly?: boolean;
    limit?: number;
    appOrigin?: string;
  },
): Promise<OrgDriftEventItem[]> {
  if (!isUuid(input.orgId)) return [];
  if (input.assessmentId !== undefined && !isUuid(input.assessmentId)) {
    throw new ValidationError('assessmentId must be a valid UUID.');
  }

  const limit = Math.min(200, Math.max(1, Math.floor(input.limit ?? 50)));
  const appOrigin = (input.appOrigin ?? 'https://audit.policai.org').replace(/\/+$/, '');
  const params: unknown[] = [input.orgId];
  const conditions: string[] = ['d.org_id = $1'];

  if (input.assessmentId) {
    params.push(input.assessmentId);
    conditions.push(`d.assessment_id = $${params.length}`);
  }
  if (input.unacknowledgedOnly) {
    conditions.push('d.acknowledged_at IS NULL');
  }
  params.push(limit);
  const limitParam = `$${params.length}`;

  type DriftRow = {
    id: string;
    assessment_id: string;
    assessment_title: string;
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

  let rows: DriftRow[];
  try {
    const res = await query<DriftRow>(
      `SELECT d.id, d.assessment_id, a.title AS assessment_title, d.policy_id,
              d.previous_revision_hash, d.new_revision_hash,
              d.previous_source_hash, d.new_source_hash,
              d.affected_obligation_count, d.detected_at, d.acknowledged_at,
              u.email AS acknowledged_by_email, d.diff_summary_json
       FROM drift_events d
       JOIN assessments a ON a.id = d.assessment_id AND a.org_id = d.org_id
       LEFT JOIN users u ON u.id = d.acknowledged_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY d.detected_at DESC
       LIMIT ${limitParam}`,
      params,
    );
    rows = res.rows;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code !== '42703') throw error;
    const legacyRes = await query<DriftRow>(
      `SELECT d.id, d.assessment_id, a.title AS assessment_title, d.policy_id,
              d.previous_revision_hash, d.new_revision_hash,
              d.previous_source_hash, d.new_source_hash,
              d.affected_obligation_count, d.detected_at, d.acknowledged_at,
              u.email AS acknowledged_by_email
       FROM drift_events d
       JOIN assessments a ON a.id = d.assessment_id AND a.org_id = d.org_id
       LEFT JOIN users u ON u.id = d.acknowledged_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY d.detected_at DESC
       LIMIT ${limitParam}`,
      params,
    );
    rows = legacyRes.rows;
  }

  return rows.map((row) => ({
    id: row.id,
    assessmentId: row.assessment_id,
    assessmentTitle: row.assessment_title,
    policyId: row.policy_id,
    previousRevisionHash: row.previous_revision_hash,
    newRevisionHash: row.new_revision_hash,
    previousSourceHash: row.previous_source_hash,
    newSourceHash: row.new_source_hash,
    affectedObligationCount: Number(row.affected_obligation_count ?? 0),
    detectedAt: new Date(row.detected_at).toISOString(),
    acknowledgedAt: row.acknowledged_at ? new Date(row.acknowledged_at).toISOString() : null,
    acknowledgedByEmail: row.acknowledged_by_email ?? null,
    diffSummary: row.diff_summary_json ?? null,
    policaiUrl: `https://policai.org/policies/${encodeURIComponent(row.policy_id)}`,
    workspaceUrl: `${appOrigin}/workspaces/${encodeURIComponent(row.assessment_id)}`,
  }));
}

export async function getAssessmentObligationsWithProvenance(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId: string;
    readinessStatus?: ReadinessStatus;
    policyId?: string;
    priority?: RemediationPriority;
    limit?: number;
  },
): Promise<{
  assessmentId: string;
  assessmentTitle: string;
  status: 'active' | 'archived';
  catalogVersion: string;
  total: number;
  obligations: AgentObligationItem[];
  notice: string;
} | null> {
  if (!isUuid(input.assessmentId)) {
    throw new ValidationError('assessmentId must be a valid UUID.');
  }

  const detail = await getOrgAssessmentDetail(query, {
    orgId: input.orgId,
    assessmentId: input.assessmentId,
  });
  if (!detail) return null;

  const policyById = new Map<string, AuditCatalogPolicy>(
    detail.catalog.policies.map((policy) => [policy.id, policy]),
  );
  const scopeByPolicyId = new Map(
    detail.catalog.ruleScopes.map((scope) => [scope.policyId, scope]),
  );
  const obligationById = new Map<string, AuditObligation>(
    detail.catalog.obligations.map((obligation) => [obligation.id, obligation]),
  );

  const limit = Math.min(250, Math.max(1, Math.floor(input.limit ?? 100)));
  const items: AgentObligationItem[] = [];

  for (const response of detail.responses) {
    if (input.readinessStatus && response.readinessStatus !== input.readinessStatus) {
      continue;
    }
    if (input.policyId && response.policyId !== input.policyId) {
      continue;
    }
    if (input.priority && response.priority !== input.priority) {
      continue;
    }

    const policy = policyById.get(response.policyId);
    const scope = scopeByPolicyId.get(response.policyId);
    const obligation = obligationById.get(response.obligationId);

    items.push({
      responseId: response.id,
      policyId: response.policyId,
      policyTitle: policy?.title ?? response.policyId,
      jurisdiction: policy?.jurisdiction ?? '',
      legalForce: scope?.legalForce ?? null,
      obligationId: response.obligationId,
      domain: obligation?.domain ?? policy?.type ?? '',
      actor: obligation?.actor ?? '',
      modality: obligation?.modality ?? '',
      action: obligation?.action ?? policy?.title ?? response.policyId,
      conditions: obligation?.conditions ?? [],
      exceptions: obligation?.exceptions ?? [],
      locator: obligation?.source.locator ?? scope?.scope?.pinpoint ?? '',
      verbatimQuote: obligation?.source.quote ?? scope?.scope?.quote ?? '',
      sourceUrl: obligation?.source.url ?? policy?.sourceUrl ?? '',
      sourceContentHash:
        obligation?.source.contentHash ||
        policy?.sourceContentHash ||
        response.pinnedSourceContentHash,
      pinnedPolicyRevisionHash: response.pinnedPolicyRevisionHash,
      pinnedSourceContentHash: response.pinnedSourceContentHash,
      readinessStatus: response.readinessStatus,
      priority: response.priority,
      controlRef: response.controlRef,
      ownerName: response.ownerName,
      dueDate: response.dueDate,
      remediationPlan: response.remediationPlan,
      controlNotes: response.controlNotes,
      attestedByEmail: response.attestedByEmail,
      attestedAt: response.attestedAt,
      updatedAt: response.updatedAt,
    });
  }

  return {
    assessmentId: detail.assessment.id,
    assessmentTitle: detail.assessment.title,
    status: detail.assessment.status,
    catalogVersion: detail.assessment.catalogVersion,
    total: items.length,
    obligations: items.slice(0, limit),
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

function lexicalFallbackClauseSearch(
  queryText: string,
  catalogs: readonly AuditCatalog[],
  allowedPolicyIds: ReadonlySet<string>,
  maxResults: number,
): ClauseSearchHit[] {
  const tokens = Array.from(
    new Set(
      queryText
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((token) => token.length >= 3),
    ),
  );
  if (tokens.length === 0) return [];

  const seenObligations = new Set<string>();
  const scored: ClauseSearchHit[] = [];

  for (const catalog of catalogs) {
    const policyById = new Map(catalog.policies.map((policy) => [policy.id, policy]));
    const scopeByPolicyId = new Map(catalog.ruleScopes.map((scope) => [scope.policyId, scope]));

    for (const obligation of catalog.obligations) {
      if (!allowedPolicyIds.has(obligation.policyId)) continue;
      if (seenObligations.has(obligation.id)) continue;

      const policy = policyById.get(obligation.policyId);
      const scope = scopeByPolicyId.get(obligation.policyId);
      const haystack = [
        policy?.title ?? '',
        obligation.action,
        obligation.source.quote,
        obligation.source.locator,
        ...obligation.topics,
      ]
        .join(' ')
        .toLowerCase();

      let matched = 0;
      for (const token of tokens) {
        if (haystack.includes(token)) matched += 1;
      }
      if (matched === 0) continue;

      seenObligations.add(obligation.id);
      scored.push({
        chunkId: `${obligation.policyId}::${obligation.id}`,
        policyId: obligation.policyId,
        policyTitle: policy?.title ?? obligation.policyId,
        jurisdiction: policy?.jurisdiction,
        policyType: policy?.type,
        legalForce: scope?.legalForce ?? null,
        locator: obligation.source.locator,
        clauseKind: obligation.modality,
        excerpt: obligation.source.quote,
        sourceUrl: obligation.source.url || policy?.sourceUrl || '',
        sourceContentHash: obligation.source.contentHash || policy?.sourceContentHash || '',
        score: Math.round((matched / tokens.length) * 10_000) / 10_000,
      });
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.chunkId.localeCompare(b.chunkId, 'en');
    })
    .slice(0, maxResults);
}

export async function searchPrivateClausesForOrg(
  query: DbQuery,
  input: {
    orgId: string;
    searchQuery: string;
    assessmentId?: string;
    policyIds?: readonly string[];
    maxResults?: number;
    semanticEnv?: PrivateSemanticEnv | null;
  },
): Promise<{
  query: string;
  searchMode: 'private_semantic' | 'lexical_fallback';
  allowedPolicyCount: number;
  hits: ClauseSearchHit[];
  notice: string;
}> {
  const cleanedQuery = input.searchQuery.trim();
  if (cleanedQuery.length < 2 || cleanedQuery.length > 512) {
    throw new ValidationError('query must be between 2 and 512 characters.');
  }
  const maxResults = Math.min(50, Math.max(1, Math.floor(input.maxResults ?? 12)));

  let allowedPolicyIds: string[] = [];
  const catalogs: AuditCatalog[] = [];

  if (input.assessmentId) {
    if (!isUuid(input.assessmentId)) {
      throw new ValidationError('assessmentId must be a valid UUID.');
    }
    const detail = await getOrgAssessmentDetail(query, {
      orgId: input.orgId,
      assessmentId: input.assessmentId,
    });
    if (!detail) {
      throw new ValidationError('Assessment not found for this organisation.');
    }
    allowedPolicyIds = detail.assessment.selectedPolicyIds;
    catalogs.push(detail.catalog);
  } else {
    const scopeRes = await query<{
      selected_policy_ids: string[] | null;
      payload: AuditCatalog | null;
    }>(
      `SELECT a.selected_policy_ids, s.payload
       FROM assessments a
       LEFT JOIN catalog_snapshots s ON s.catalog_version = a.catalog_version
       WHERE a.org_id = $1
       ORDER BY a.updated_at DESC
       LIMIT 25`,
      [input.orgId],
    );
    const policySet = new Set<string>();
    const seenVersions = new Set<string>();
    for (const row of scopeRes.rows) {
      for (const policyId of row.selected_policy_ids ?? []) {
        if (policyId) policySet.add(policyId);
      }
      if (row.payload && !seenVersions.has(row.payload.catalogVersion)) {
        seenVersions.add(row.payload.catalogVersion);
        catalogs.push(row.payload);
      }
    }
    allowedPolicyIds = Array.from(policySet);
  }

  if (input.policyIds && input.policyIds.length > 0) {
    const requested = new Set(input.policyIds.map((id) => id.trim()).filter(Boolean));
    allowedPolicyIds =
      allowedPolicyIds.length > 0
        ? allowedPolicyIds.filter((id) => requested.has(id))
        : Array.from(requested);
  }

  if (allowedPolicyIds.length === 0) {
    return {
      query: cleanedQuery,
      searchMode: 'lexical_fallback',
      allowedPolicyCount: 0,
      hits: [],
      notice: NON_LEGAL_ADVICE_NOTICE,
    };
  }

  const resolvedEnv =
    input.semanticEnv === undefined ? await resolveCloudflareSemanticEnv() : input.semanticEnv;

  const semanticHits = await queryPrivateSemanticClauses({
    queries: [cleanedQuery],
    allowedPolicyIds,
    env: resolvedEnv,
    maxResults,
  });

  if (semanticHits.length > 0) {
    return {
      query: cleanedQuery,
      searchMode: 'private_semantic',
      allowedPolicyCount: allowedPolicyIds.length,
      hits: semanticHits,
      notice: NON_LEGAL_ADVICE_NOTICE,
    };
  }

  const fallbackHits = lexicalFallbackClauseSearch(
    cleanedQuery,
    catalogs,
    new Set(allowedPolicyIds),
    maxResults,
  );

  return {
    query: cleanedQuery,
    searchMode: 'lexical_fallback',
    allowedPolicyCount: allowedPolicyIds.length,
    hits: fallbackHits,
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

async function persistAgentDocumentReviewWithoutUser(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId: string;
    documentName: string;
    documentType: ReviewDocumentType;
    sourceFormat: 'txt' | 'md';
    documentHash: string;
    wordCount: number;
    paragraphCount: number;
    searchMode: ReviewSearchMode;
    findings: ReturnType<typeof reviewDocument>['findings'];
  },
): Promise<DocumentReviewRecord | null> {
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

  const createdReviewRes = await query<{
    id: string;
    created_at: string;
  }>(
    `INSERT INTO document_reviews (
       org_id, assessment_id, document_name, document_type, source_format,
       document_hash, word_count, paragraph_count, search_mode,
       summary_counts_json, created_by, created_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, NULL, $11::timestamptz)
     RETURNING id, created_at`,
    [
      input.orgId,
      input.assessmentId,
      input.documentName,
      input.documentType,
      input.sourceFormat,
      input.documentHash,
      input.wordCount,
      input.paragraphCount,
      input.searchMode,
      JSON.stringify(summaryCounts),
      nowIso,
    ],
  );
  const reviewRow = createdReviewRes.rows[0];

  const findings: DocumentReviewFindingRecord[] = [];
  if (input.findings.length > 0) {
    const tuples: string[] = [];
    const params: unknown[] = [];
    for (const finding of input.findings) {
      const base = params.length;
      const customRuleId =
        finding.customRuleId && isUuid(finding.customRuleId) ? finding.customRuleId : null;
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
      tuples.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, $${base + 14}, $${base + 15}, $${base + 16}, $${base + 17}, $${base + 18}, $${base + 19}, $${base + 20}, $${base + 21}::timestamptz, $${base + 21}::timestamptz)`,
      );
    }

    const findingsRes = await query<{
      id: string;
      created_at: string;
      updated_at: string;
    }>(
      `INSERT INTO document_review_findings (
         org_id, review_id, assessment_id, severity, disposition, disposition_note,
         source_kind, title, rationale, matched_excerpt, paragraph_number,
         policy_id, policy_title, obligation_id, custom_rule_id, source_quote,
         source_locator, source_url, source_content_hash, suggested_action,
         created_at, updated_at
       )
       VALUES ${tuples.join(', ')}
       RETURNING id, created_at, updated_at`,
      params,
    );

    for (let i = 0; i < input.findings.length; i += 1) {
      const draft = input.findings[i];
      const saved = findingsRes.rows[i];
      findings.push({
        id: saved?.id ?? `finding-${i}`,
        orgId: input.orgId,
        reviewId: reviewRow.id,
        assessmentId: input.assessmentId,
        severity: draft.severity,
        disposition: 'open',
        dispositionNote: '',
        sourceKind: draft.sourceKind,
        title: draft.title,
        rationale: draft.rationale,
        matchedExcerpt: draft.matchedExcerpt,
        paragraphNumber: draft.paragraphNumber,
        policyId: draft.policyId,
        policyTitle: draft.policyTitle,
        obligationId: draft.obligationId,
        customRuleId: draft.customRuleId,
        sourceQuote: draft.sourceQuote,
        sourceLocator: draft.sourceLocator,
        sourceUrl: draft.sourceUrl,
        sourceContentHash: draft.sourceContentHash,
        suggestedAction: draft.suggestedAction,
        linkedResponseId: null,
        updatedBy: null,
        createdAt: saved?.created_at ? new Date(saved.created_at).toISOString() : nowIso,
        updatedAt: saved?.updated_at ? new Date(saved.updated_at).toISOString() : nowIso,
      });
    }
  }

  await query(
    `UPDATE assessments SET updated_at = $3::timestamptz WHERE id = $1 AND org_id = $2`,
    [input.assessmentId, input.orgId, nowIso],
  );

  return {
    id: reviewRow.id,
    orgId: input.orgId,
    assessmentId: input.assessmentId,
    documentName: input.documentName,
    documentType: input.documentType,
    sourceFormat: input.sourceFormat,
    documentHash: input.documentHash,
    wordCount: input.wordCount,
    paragraphCount: input.paragraphCount,
    searchMode: input.searchMode,
    summaryCounts,
    createdBy: null,
    createdByEmail: null,
    createdAt: new Date(reviewRow.created_at).toISOString(),
    findings,
  };
}

export async function runPrivateDocumentTriageForOrg(input: {
  runQuery: DbRunner;
  runTransaction: DbRunner;
  auth: ApiKeyAuthContext;
  assessmentId: string;
  title?: string;
  documentName?: string;
  documentType?: unknown;
  content: string;
  sourceFormat?: 'txt' | 'md';
  persist?: boolean;
  semanticEnv?: PrivateSemanticEnv | null;
}): Promise<{
  persisted: boolean;
  reviewId: string | null;
  assessmentId: string;
  documentName: string;
  documentType: ReviewDocumentType;
  documentHash: string;
  wordCount: number;
  paragraphCount: number;
  searchMode: ReviewSearchMode;
  summaryCounts: ReturnType<typeof computeReviewSummaryCounts>;
  findings: Array<Record<string, unknown>>;
  triageNotice: string;
  notice: string;
}> {
  if (input.auth.role !== 'contributor') {
    throw new AuthError(403, 'Contributor API key role is required to triage documents.');
  }
  if (!isUuid(input.assessmentId)) {
    throw new ValidationError('assessmentId must be a valid UUID.');
  }
  const documentType: ReviewDocumentType =
    input.documentType === undefined || input.documentType === null || input.documentType === ''
      ? 'internal_policy'
      : isReviewDocumentType(input.documentType)
        ? input.documentType
        : (() => {
            throw new ValidationError('Invalid documentType.');
          })();

  const resolvedName = (input.title || input.documentName || '').trim();
  const inferredFormat: 'txt' | 'md' =
    input.sourceFormat === 'md' || resolvedName.toLowerCase().endsWith('.md') ? 'md' : 'txt';

  const extracted = await extractDocumentFromText({
    documentName: resolvedName || undefined,
    text: input.content,
    sourceFormat: inferredFormat,
  });

  const loaded = await input.runQuery(async (query) => {
    const detail = await getOrgAssessmentDetail(query, {
      orgId: input.auth.orgId,
      assessmentId: input.assessmentId,
    });
    if (!detail) return null;
    assertAssessmentWritable(detail.assessment.status);
    const customRules = await listOrgCustomRules(query, {
      orgId: input.auth.orgId,
      enabledOnly: true,
    });
    return { detail, customRules };
  });

  if (!loaded) {
    throw new ValidationError('Assessment not found for this organisation.');
  }

  const scoped = selectPackScope(loaded.detail.catalog, {
    packKind: 'organisation_pack',
    audiences: loaded.detail.assessment.audiences,
    jurisdictions: loaded.detail.assessment.jurisdictions,
    policyIds: loaded.detail.assessment.selectedPolicyIds,
  });

  const policiesById = new Map(
    loaded.detail.catalog.policies.map((policy) => [policy.id, policy]),
  );

  const queries = buildClauseSearchQueries(extracted.paragraphs, 3);
  const semanticEnv =
    input.semanticEnv === undefined ? await resolveCloudflareSemanticEnv() : input.semanticEnv;
  const semanticHits =
    queries.length > 0 && scoped.policies.length > 0
      ? await queryPrivateSemanticClauses({
          queries,
          allowedPolicyIds: scoped.policies.map((policy) => policy.id),
          env: semanticEnv,
        })
      : [];

  const searchMode: ReviewSearchMode = semanticHits.length > 0 ? 'hybrid' : 'lexical';
  const reviewOutput = reviewDocument({
    paragraphs: extracted.paragraphs,
    obligations: scoped.obligations,
    policiesById,
    customRules: loaded.customRules,
    clauseHits: semanticHits,
    searchMode,
  });

  const documentName = (resolvedName || extracted.documentName).slice(0, 200);
  const shouldPersist = input.persist !== false;

  if (shouldPersist) {
    const persisted = await input.runTransaction(async (query) => {
      if (input.auth.createdBy && isUuid(input.auth.createdBy)) {
        return createDocumentReview(query, {
          orgId: input.auth.orgId,
          assessmentId: input.assessmentId,
          actorUserId: input.auth.createdBy,
          actorEmail: null,
          actorRole: input.auth.role,
          documentName,
          documentType,
          sourceFormat: inferredFormat,
          documentHash: extracted.documentHash,
          wordCount: extracted.wordCount,
          paragraphCount: extracted.paragraphs.length,
          searchMode: reviewOutput.searchMode,
          findings: reviewOutput.findings,
        });
      }
      return persistAgentDocumentReviewWithoutUser(query, {
        orgId: input.auth.orgId,
        assessmentId: input.assessmentId,
        documentName,
        documentType,
        sourceFormat: inferredFormat,
        documentHash: extracted.documentHash,
        wordCount: extracted.wordCount,
        paragraphCount: extracted.paragraphs.length,
        searchMode: reviewOutput.searchMode,
        findings: reviewOutput.findings,
      });
    });

    if (!persisted) {
      throw new ValidationError('Assessment not found for this organisation.');
    }

    return {
      persisted: true,
      reviewId: persisted.id,
      assessmentId: persisted.assessmentId,
      documentName: persisted.documentName,
      documentType: persisted.documentType,
      documentHash: persisted.documentHash,
      wordCount: persisted.wordCount,
      paragraphCount: persisted.paragraphCount,
      searchMode: persisted.searchMode,
      summaryCounts: persisted.summaryCounts,
      findings: persisted.findings as unknown as Array<Record<string, unknown>>,
      triageNotice: TRIAGE_BOUNDARY_NOTICE,
      notice: NON_LEGAL_ADVICE_NOTICE,
    };
  }

  return {
    persisted: false,
    reviewId: null,
    assessmentId: input.assessmentId,
    documentName,
    documentType,
    documentHash: extracted.documentHash,
    wordCount: extracted.wordCount,
    paragraphCount: extracted.paragraphs.length,
    searchMode: reviewOutput.searchMode,
    summaryCounts: reviewOutput.summaryCounts,
    findings: reviewOutput.findings as unknown as Array<Record<string, unknown>>,
    triageNotice: TRIAGE_BOUNDARY_NOTICE,
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

export async function routeFindingToGapViaAgent(input: {
  runTransaction: DbRunner;
  auth: ApiKeyAuthContext;
  assessmentId: string;
  reviewId: string;
  findingId: string;
  rationaleNote?: string | null;
  targetStatus?: unknown;
}) {
  if (input.auth.role !== 'contributor') {
    throw new AuthError(403, 'Contributor API key role is required to escalate findings.');
  }
  assertAgentAllowedGapStatus(input.targetStatus);

  if (
    !isUuid(input.assessmentId) ||
    !isUuid(input.reviewId) ||
    !isUuid(input.findingId)
  ) {
    throw new ValidationError('assessmentId, reviewId, and findingId must be valid UUIDs.');
  }

  const result = await input.runTransaction(async (query) => {
    if (input.auth.createdBy && isUuid(input.auth.createdBy)) {
      return routeFindingToGap(query, {
        orgId: input.auth.orgId,
        assessmentId: input.assessmentId,
        reviewId: input.reviewId,
        findingId: input.findingId,
        actorUserId: input.auth.createdBy,
        actorEmail: null,
        actorRole: input.auth.role,
        dispositionNote: input.rationaleNote ?? '',
      });
    }

    const note = (input.rationaleNote ?? '').trim().slice(0, 1000);
    const existingRes = await query<{
      id: string;
      severity: string;
      title: string;
      rationale: string;
      suggested_action: string | null;
      paragraph_number: number | null;
      policy_id: string | null;
      obligation_id: string | null;
      source_content_hash: string | null;
      linked_response_id: string | null;
      assessment_status: string;
      document_name: string;
    }>(
      `SELECT f.id, f.severity, f.title, f.rationale, f.suggested_action,
              f.paragraph_number, f.policy_id, f.obligation_id,
              f.source_content_hash, f.linked_response_id,
              a.status AS assessment_status, r.document_name
       FROM document_review_findings f
       JOIN document_reviews r
         ON r.id = f.review_id AND r.assessment_id = f.assessment_id AND r.org_id = f.org_id
       JOIN assessments a
         ON a.id = f.assessment_id AND a.org_id = f.org_id
       WHERE f.id = $1 AND f.review_id = $2 AND f.assessment_id = $3 AND f.org_id = $4
       FOR SHARE OF a`,
      [input.findingId, input.reviewId, input.assessmentId, input.auth.orgId],
    );
    const existing = existingRes.rows[0];
    if (!existing) return null;
    assertAssessmentWritable(existing.assessment_status);

    const nowIso = new Date().toISOString();
    let linkedResponseId = existing.linked_response_id;

    if (existing.obligation_id && existing.policy_id) {
      const updated = await query<{ id: string; readiness_status: string }>(
        `UPDATE obligation_responses
         SET readiness_status = 'gap_identified',
             updated_at = $5::timestamptz
         WHERE assessment_id = $1 AND org_id = $2 AND policy_id = $3 AND obligation_id = $4
         RETURNING id, readiness_status`,
        [
          input.assessmentId,
          input.auth.orgId,
          existing.policy_id,
          existing.obligation_id,
          nowIso,
        ],
      );
      const updatedRow = updated.rows[0];
      if (updatedRow) {
        linkedResponseId = updatedRow.id;
        await query(
          `INSERT INTO attestation_events (
             org_id, response_id, actor_user_id, previous_status,
             new_status, note, source_content_hash
           )
           VALUES ($1, $2, NULL, NULL, 'gap_identified', $3, $4)`,
          [
            input.auth.orgId,
            updatedRow.id,
            note || `API key ${input.auth.keyPrefix} escalated finding to gap_identified`,
            existing.source_content_hash ?? '',
          ],
        );
      }
    }

    await query(
      `UPDATE document_review_findings
       SET disposition = 'routed_to_gap',
           disposition_note = $5,
           linked_response_id = $6,
           updated_at = $7::timestamptz
       WHERE id = $1 AND review_id = $2 AND assessment_id = $3 AND org_id = $4`,
      [
        input.findingId,
        input.reviewId,
        input.assessmentId,
        input.auth.orgId,
        note,
        linkedResponseId,
        nowIso,
      ],
    );

    return {
      finding: {
        id: existing.id,
        disposition: 'routed_to_gap',
        dispositionNote: note,
        linkedResponseId,
      },
      summaryCounts: null,
      routedResponse: linkedResponseId
        ? { id: linkedResponseId, readinessStatus: 'gap_identified' }
        : null,
      attestationEvent: null,
    };
  });

  if (!result) {
    throw new ValidationError('Review finding not found for this organisation and assessment.');
  }

  return {
    ...result,
    readinessStatus: 'gap_identified',
    guardrailNote: GAP_ESCALATION_GUARDRAIL_NOTE,
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

export async function listOrgAiSystemsWithDriftImpact(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId?: string;
    riskTier?: AiSystemRiskTier;
    usesAdmApp17?: boolean;
  },
) {
  if (input.assessmentId !== undefined && !isUuid(input.assessmentId)) {
    throw new ValidationError('assessmentId must be a valid UUID.');
  }

  const systems = input.assessmentId
    ? await listAssessmentAiSystems(query, {
        orgId: input.orgId,
        assessmentId: input.assessmentId,
      })
    : await listOrgAiSystemsSummary(query, { orgId: input.orgId });

  const filtered = systems.filter((system) => {
    if (input.riskTier && system.riskTier !== input.riskTier) return false;
    if (input.usesAdmApp17 !== undefined && system.usesAdmApp17 !== input.usesAdmApp17) {
      return false;
    }
    return true;
  });

  const unacknowledgedDrifts = await listOrgDriftEvents(query, {
    orgId: input.orgId,
    assessmentId: input.assessmentId,
    unacknowledgedOnly: true,
    limit: 100,
  });
  const driftedPolicyIds = Array.from(
    new Set(unacknowledgedDrifts.map((event) => event.policyId)),
  );
  const driftImpact = await countImpactedAiSystemsForOrgDrift(query, {
    orgId: input.orgId,
    policyIds: driftedPolicyIds,
    assessmentId: input.assessmentId,
  });

  return {
    orgId: input.orgId,
    assessmentId: input.assessmentId ?? null,
    total: filtered.length,
    admApp17Count: filtered.filter((system) => system.usesAdmApp17).length,
    systems: filtered,
    driftImpact,
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

export async function exportAssessmentPackForAgent(
  query: DbQuery,
  input: {
    orgId: string;
    orgName: string;
    assessmentId: string;
    format?: 'json' | 'markdown' | 'md';
    view?: ExportView;
  },
) {
  if (!isUuid(input.assessmentId)) {
    throw new ValidationError('assessmentId must be a valid UUID.');
  }
  const detail = await getOrgAssessmentDetail(query, {
    orgId: input.orgId,
    assessmentId: input.assessmentId,
  });
  if (!detail) {
    throw new ValidationError('Assessment not found for this organisation.');
  }

  const view: ExportView = input.view ?? 'full';
  const responsesByObligationId: Record<string, ExportResponseOverlay> = {};
  for (const response of detail.responses) {
    responsesByObligationId[response.obligationId] = {
      readinessStatus: response.readinessStatus,
      ownerName: response.ownerName,
      controlNotes: response.controlNotes,
      evidenceLinks: response.evidenceLinks,
      dueDate: response.dueDate,
      attestedAt: response.attestedAt,
      attestedByEmail: response.attestedByEmail,
      controlRef: response.controlRef,
      priority: response.priority,
      remediationPlan: response.remediationPlan,
    };
  }

  const doc = buildAuditPackDocument({
    catalog: detail.catalog,
    scope: {
      packKind: 'organisation_pack',
      audiences: detail.assessment.audiences,
      jurisdictions: detail.assessment.jurisdictions,
      policyIds: detail.assessment.selectedPolicyIds,
    },
    packTitle: detail.assessment.title,
    preparedFor: input.orgName,
    responsesByObligationId,
    driftEvents: detail.driftEvents,
  });

  if (input.format === 'markdown' || input.format === 'md') {
    return {
      format: 'markdown',
      view,
      assessmentId: detail.assessment.id,
      catalogVersion: detail.assessment.catalogVersion,
      content: renderAuditPackMarkdown(doc, { view }),
      notice: NON_LEGAL_ADVICE_NOTICE,
    };
  }

  return {
    format: 'json',
    view,
    assessmentId: detail.assessment.id,
    catalogVersion: detail.assessment.catalogVersion,
    pack: JSON.parse(renderAuditPackJson(doc, { view })) as Record<string, unknown>,
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function rpcSuccess(id: string | number | null, result: unknown): McpDispatchResult {
  return {
    httpStatus: 200,
    body: {
      jsonrpc: '2.0',
      id,
      result,
    },
  };
}

function rpcError(
  httpStatus: number,
  id: string | number | null,
  code: number,
  message: string,
  data?: Record<string, unknown>,
): McpDispatchResult {
  return {
    httpStatus,
    body: {
      jsonrpc: '2.0',
      id,
      error: {
        code,
        message,
        ...(data ? { data } : {}),
      },
    },
  };
}

async function executeMcpTool(
  tool: McpToolDefinition,
  rawArgs: Record<string, unknown>,
  input: McpDispatchInput,
): Promise<Record<string, unknown>> {
  switch (tool.name) {
    case 'audit_list_assessments': {
      const status =
        rawArgs.status === 'active' || rawArgs.status === 'archived' || rawArgs.status === 'all'
          ? rawArgs.status
          : 'all';
      const all = await input.runQuery((query) =>
        listOrgAssessments(query, input.auth.orgId),
      );
      const assessments =
        status === 'all' ? all : all.filter((item) => item.status === status);
      return {
        orgId: input.auth.orgId,
        statusFilter: status,
        total: assessments.length,
        assessments,
        notice: NON_LEGAL_ADVICE_NOTICE,
      };
    }

    case 'audit_get_obligations': {
      const assessmentId = typeof rawArgs.assessmentId === 'string' ? rawArgs.assessmentId : '';
      const readinessStatus =
        rawArgs.readinessStatus === undefined
          ? undefined
          : isReadinessStatus(rawArgs.readinessStatus)
            ? rawArgs.readinessStatus
            : (() => {
                throw new ValidationError('Invalid readinessStatus filter.');
              })();
      const priority =
        rawArgs.priority === undefined
          ? undefined
          : isRemediationPriority(rawArgs.priority)
            ? rawArgs.priority
            : (() => {
                throw new ValidationError('Invalid priority filter.');
              })();
      const policyId =
        typeof rawArgs.policyId === 'string' && rawArgs.policyId.trim()
          ? rawArgs.policyId.trim()
          : undefined;
      const limit =
        typeof rawArgs.limit === 'number' && Number.isFinite(rawArgs.limit)
          ? rawArgs.limit
          : undefined;

      const result = await input.runQuery((query) =>
        getAssessmentObligationsWithProvenance(query, {
          orgId: input.auth.orgId,
          assessmentId,
          readinessStatus,
          policyId,
          priority,
          limit,
        }),
      );
      if (!result) {
        throw new ValidationError('Assessment not found for this organisation.');
      }
      return result as unknown as Record<string, unknown>;
    }

    case 'audit_search_clauses_private': {
      const searchQuery = typeof rawArgs.query === 'string' ? rawArgs.query : '';
      const assessmentId =
        typeof rawArgs.assessmentId === 'string' && rawArgs.assessmentId.trim()
          ? rawArgs.assessmentId.trim()
          : undefined;
      const policyIds = Array.isArray(rawArgs.policyIds)
        ? rawArgs.policyIds.filter((item): item is string => typeof item === 'string')
        : undefined;
      const maxResults =
        typeof rawArgs.maxResults === 'number' && Number.isFinite(rawArgs.maxResults)
          ? rawArgs.maxResults
          : undefined;

      return (await input.runQuery((query) =>
        searchPrivateClausesForOrg(query, {
          orgId: input.auth.orgId,
          searchQuery,
          assessmentId,
          policyIds,
          maxResults,
          semanticEnv: input.semanticEnv,
        }),
      )) as unknown as Record<string, unknown>;
    }

    case 'audit_triage_document': {
      const assessmentId = typeof rawArgs.assessmentId === 'string' ? rawArgs.assessmentId : '';
      const content = typeof rawArgs.content === 'string' ? rawArgs.content : '';
      const title = typeof rawArgs.title === 'string' ? rawArgs.title : undefined;
      const documentName =
        typeof rawArgs.documentName === 'string' ? rawArgs.documentName : undefined;
      const sourceFormat =
        rawArgs.sourceFormat === 'md' || rawArgs.sourceFormat === 'txt'
          ? rawArgs.sourceFormat
          : undefined;
      const persist = typeof rawArgs.persist === 'boolean' ? rawArgs.persist : true;

      return (await runPrivateDocumentTriageForOrg({
        runQuery: input.runQuery,
        runTransaction: input.runTransaction,
        auth: input.auth,
        assessmentId,
        title,
        documentName,
        documentType: rawArgs.documentType,
        content,
        sourceFormat,
        persist,
        semanticEnv: input.semanticEnv,
      })) as unknown as Record<string, unknown>;
    }

    case 'audit_list_drift_events': {
      const assessmentId =
        typeof rawArgs.assessmentId === 'string' && rawArgs.assessmentId.trim()
          ? rawArgs.assessmentId.trim()
          : undefined;
      const unacknowledgedOnly =
        typeof rawArgs.unacknowledgedOnly === 'boolean' ? rawArgs.unacknowledgedOnly : false;
      const limit =
        typeof rawArgs.limit === 'number' && Number.isFinite(rawArgs.limit)
          ? rawArgs.limit
          : undefined;

      const driftEvents = await input.runQuery((query) =>
        listOrgDriftEvents(query, {
          orgId: input.auth.orgId,
          assessmentId,
          unacknowledgedOnly,
          limit,
          appOrigin: input.appOrigin,
        }),
      );
      return {
        orgId: input.auth.orgId,
        total: driftEvents.length,
        driftEvents,
        notice: NON_LEGAL_ADVICE_NOTICE,
      };
    }

    case 'audit_list_ai_systems': {
      const assessmentId =
        typeof rawArgs.assessmentId === 'string' && rawArgs.assessmentId.trim()
          ? rawArgs.assessmentId.trim()
          : undefined;
      const riskTier =
        rawArgs.riskTier === undefined
          ? undefined
          : isAiSystemRiskTier(rawArgs.riskTier)
            ? rawArgs.riskTier
            : (() => {
                throw new ValidationError('Invalid riskTier filter.');
              })();
      const usesAdmApp17 =
        typeof rawArgs.usesAdmApp17 === 'boolean' ? rawArgs.usesAdmApp17 : undefined;

      return (await input.runQuery((query) =>
        listOrgAiSystemsWithDriftImpact(query, {
          orgId: input.auth.orgId,
          assessmentId,
          riskTier,
          usesAdmApp17,
        }),
      )) as unknown as Record<string, unknown>;
    }

    case 'audit_route_finding_to_gap': {
      const assessmentId = typeof rawArgs.assessmentId === 'string' ? rawArgs.assessmentId : '';
      const reviewId = typeof rawArgs.reviewId === 'string' ? rawArgs.reviewId : '';
      const findingId = typeof rawArgs.findingId === 'string' ? rawArgs.findingId : '';
      const rationaleNote =
        typeof rawArgs.rationaleNote === 'string' ? rawArgs.rationaleNote : undefined;

      return (await routeFindingToGapViaAgent({
        runTransaction: input.runTransaction,
        auth: input.auth,
        assessmentId,
        reviewId,
        findingId,
        rationaleNote,
        targetStatus: rawArgs.targetStatus,
      })) as unknown as Record<string, unknown>;
    }

    case 'audit_export_pack': {
      const assessmentId = typeof rawArgs.assessmentId === 'string' ? rawArgs.assessmentId : '';
      const rawFormat = rawArgs.format ?? 'json';
      if (rawFormat !== 'json' && rawFormat !== 'markdown' && rawFormat !== 'md') {
        throw new ValidationError('format must be json or markdown.');
      }
      const rawView = rawArgs.view ?? 'full';
      if (
        rawView !== 'full' &&
        rawView !== 'executive' &&
        rawView !== 'gaps' &&
        rawView !== 'summary'
      ) {
        throw new ValidationError('view must be full, executive, gaps, or summary.');
      }

      return (await input.runQuery((query) =>
        exportAssessmentPackForAgent(query, {
          orgId: input.auth.orgId,
          orgName: input.auth.orgName,
          assessmentId,
          format: rawFormat,
          view: rawView,
        }),
      )) as unknown as Record<string, unknown>;
    }

    default:
      throw new ValidationError(`Unknown tool: ${tool.name}`);
  }
}

export async function handleMcpJsonRpcRequest(
  input: McpDispatchInput,
): Promise<McpDispatchResult> {
  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) {
    return rpcError(400, null, -32600, 'Invalid JSON-RPC 2.0 request object.');
  }

  const req = input.body as Record<string, unknown>;
  const id =
    typeof req.id === 'string' || typeof req.id === 'number' || req.id === null
      ? req.id
      : undefined;

  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string' || !req.method.trim()) {
    return rpcError(400, id ?? null, -32600, 'Invalid JSON-RPC 2.0 request.');
  }

  const method = req.method.trim();

  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return { httpStatus: 202, body: null };
  }

  const responseId = id ?? null;

  if (method === 'initialize') {
    return rpcSuccess(responseId, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: MCP_SERVER_INFO,
      instructions:
        'Policai Audit private workspace MCP server. Scoped strictly to your authenticated organisation. API keys can inspect obligations, run private document triage, and escalate findings to gap_identified; human auditors own formal attestations and drift acknowledgements. General information and source-evidence infrastructure only, not legal advice.',
    });
  }

  if (method === 'ping') {
    return rpcSuccess(responseId, {});
  }

  if (method === 'tools/list') {
    return rpcSuccess(responseId, {
      tools: MCP_TOOLS.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: {
          readOnlyHint: !tool.requiresContributor,
          destructiveHint: false,
          openWorldHint: false,
        },
      })),
    });
  }

  if (method === 'tools/call') {
    const params = asRecord(req.params);
    const toolName = typeof params.name === 'string' ? params.name.trim() : '';
    const tool = TOOL_BY_NAME.get(toolName);
    if (!tool) {
      return rpcError(200, responseId, -32602, `Unknown tool: ${toolName || '(empty)'}`);
    }

    try {
      assertBearerScope(input.auth, tool.requiredScope);

      await input.runQuery((query) =>
        assertOrgApiQuota(query, {
          orgId: input.auth.orgId,
          planTier: input.auth.planTier,
          metric: tool.metric,
          units: 1,
          nowMs: input.nowMs,
        }),
      );

      const toolArgs = asRecord(params.arguments);
      const output = await executeMcpTool(tool, toolArgs, input);

      await input.runQuery((query) =>
        recordApiUsageEvent(query, {
          orgId: input.auth.orgId,
          apiKeyId: input.auth.keyId,
          routeOrTool: tool.name,
          metric: tool.metric,
          units: 1,
        }),
      );

      return rpcSuccess(responseId, {
        content: [
          {
            type: 'text',
            text: JSON.stringify(output, null, 2),
          },
        ],
        structuredContent: output,
      });
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        return rpcError(429, responseId, -32029, error.message, {
          metric: error.metric,
          limit: error.limit,
          used: error.used,
          plan: error.plan,
          upgradeUrl: API_UPGRADE_URL,
        });
      }
      if (error instanceof AuthError) {
        return rpcError(
          error.status,
          responseId,
          error.status === 401 ? -32001 : -32003,
          error.message,
        );
      }
      if (error instanceof ConflictError) {
        return rpcError(409, responseId, -32009, error.message);
      }
      if (error instanceof ValidationError) {
        return rpcError(200, responseId, -32602, error.message);
      }
      console.error(error);
      return rpcError(
        500,
        responseId,
        -32603,
        'Something went wrong on our side. Please try again.',
      );
    }
  }

  return rpcError(200, responseId, -32601, `Method not found: ${method}`);
}
