import { describe, expect, it } from 'vitest';
import { AuthError } from './auth';
import type { DbQuery } from './db';
import { ConflictError, ValidationError } from './errors';
import {
  createDocumentReview,
  createOrgCustomRule,
  deleteOrgCustomRule,
  listAssessmentReviews,
  listOrgCustomRules,
  routeFindingToGap,
  updateFindingDisposition,
  updateOrgCustomRule,
} from './review-store';
import type { ReviewFindingDraft } from './review-types';

const ORG = '11111111-1111-4111-8111-111111111111';
const ASSESSMENT = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const RULE_ID = '44444444-4444-4444-8444-444444444444';
const REVIEW_ID = '55555555-5555-4555-8555-555555555555';
const FINDING_ID = '66666666-6666-4666-8666-666666666666';
const RESPONSE_ID = '77777777-7777-4777-8777-777777777777';
const EVENT_ID = '88888888-8888-4888-8888-888888888888';

const SAMPLE_FINDING: ReviewFindingDraft = {
  severity: 'attention_required',
  sourceKind: 'obligation',
  title: 'Must not use generative AI to draft affidavits',
  rationale: 'Paragraph 1 permits drafting affidavits with generative AI.',
  matchedExcerpt: 'Lawyers may use generative AI to draft affidavits.',
  paragraphNumber: 1,
  policyId: 'nsw-sc-gen-23',
  policyTitle: 'Supreme Court of NSW Practice Note SC Gen 23',
  obligationId: 'nsw-sc-gen-23-001',
  customRuleId: null,
  sourceQuote: 'Generative AI must not be used to generate the content of affidavits.',
  sourceLocator: 'Paragraph 10',
  sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
  sourceContentHash: 'a'.repeat(64),
  suggestedAction: 'Revise paragraph 1 and route to Gap Register.',
};

describe('review-store graceful 42P01 handling and org scoping', () => {
  it('returns empty arrays on Postgres 42P01 for read queries and rethrows other errors', async () => {
    const missingTableQuery = (async () => {
      const error = new Error('relation "document_reviews" does not exist') as Error & {
        code: string;
      };
      error.code = '42P01';
      throw error;
    }) as unknown as DbQuery;

    await expect(listOrgCustomRules(missingTableQuery, { orgId: ORG })).resolves.toEqual([]);
    await expect(
      listAssessmentReviews(missingTableQuery, { orgId: ORG, assessmentId: ASSESSMENT }),
    ).resolves.toEqual([]);

    const unexpectedQuery = (async () => {
      const error = new Error('connection refused') as Error & { code: string };
      error.code = '08006';
      throw error;
    }) as unknown as DbQuery;

    await expect(listOrgCustomRules(unexpectedQuery, { orgId: ORG })).rejects.toThrow(
      'connection refused',
    );
    await expect(
      listAssessmentReviews(unexpectedQuery, { orgId: ORG, assessmentId: ASSESSMENT }),
    ).rejects.toThrow('connection refused');
  });

  it('scopes custom rules and reviews strictly by org_id', async () => {
    const seenCalls: Array<{ sql: string; values: readonly unknown[] | undefined }> = [];
    const query = (async (sql: string, values?: readonly unknown[]) => {
      seenCalls.push({ sql, values });
      if (sql.includes('FROM org_custom_rules')) {
        return {
          rows: [
            {
              id: RULE_ID,
              org_id: ORG,
              title: 'No unapproved models',
              category: 'Governance',
              requirement_text: 'Staff must not use unapproved models for client advice.',
              keywords: ['unapproved models'],
              severity: 'attention_required',
              enabled: true,
              created_by: USER,
              created_at: '2026-12-04T00:00:00.000Z',
              updated_at: '2026-12-04T00:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM document_reviews')) {
        return {
          rows: [
            {
              id: REVIEW_ID,
              org_id: ORG,
              assessment_id: ASSESSMENT,
              document_name: 'policy.md',
              document_type: 'internal_policy',
              source_format: 'md',
              document_hash: 'f'.repeat(64),
              word_count: 120,
              paragraph_count: 4,
              search_mode: 'hybrid',
              summary_counts_json: {},
              created_by: USER,
              created_by_email: 'auditor@firm.com.au',
              created_at: '2026-12-04T01:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM document_review_findings')) {
        return {
          rows: [
            {
              id: FINDING_ID,
              org_id: ORG,
              review_id: REVIEW_ID,
              assessment_id: ASSESSMENT,
              severity: 'attention_required',
              disposition: 'open',
              disposition_note: '',
              source_kind: 'obligation',
              title: SAMPLE_FINDING.title,
              rationale: SAMPLE_FINDING.rationale,
              matched_excerpt: SAMPLE_FINDING.matchedExcerpt,
              paragraph_number: 1,
              policy_id: SAMPLE_FINDING.policyId,
              policy_title: SAMPLE_FINDING.policyTitle,
              obligation_id: SAMPLE_FINDING.obligationId,
              custom_rule_id: null,
              source_quote: SAMPLE_FINDING.sourceQuote,
              source_locator: SAMPLE_FINDING.sourceLocator,
              source_url: SAMPLE_FINDING.sourceUrl,
              source_content_hash: SAMPLE_FINDING.sourceContentHash,
              suggested_action: SAMPLE_FINDING.suggestedAction,
              linked_response_id: null,
              updated_by: null,
              created_at: '2026-12-04T01:00:00.000Z',
              updated_at: '2026-12-04T01:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    const rules = await listOrgCustomRules(query, { orgId: ORG, enabledOnly: true });
    expect(rules).toHaveLength(1);
    expect(rules[0].orgId).toBe(ORG);

    const reviews = await listAssessmentReviews(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
    });
    expect(reviews).toHaveLength(1);
    expect(reviews[0].findings).toHaveLength(1);
    expect(reviews[0].summaryCounts.attentionRequired).toBe(1);

    for (const call of seenCalls) {
      expect(call.sql).toContain('org_id =');
      expect(call.values).toContain(ORG);
    }
  });
});

describe('review-store RBAC and custom rules lifecycle', () => {
  it('enforces contributor for rule create/update and auditor for rule delete', async () => {
    const writes: string[] = [];
    const query = (async (sql: string, values: unknown[] = []) => {
      if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) {
        writes.push(sql.trim().split(/\s+/).slice(0, 2).join(' '));
      }
      if (sql.includes('INSERT INTO org_custom_rules')) {
        return {
          rows: [
            {
              id: RULE_ID,
              org_id: values[0],
              title: values[1],
              category: values[2],
              requirement_text: values[3],
              keywords: values[4],
              severity: values[5],
              enabled: values[6],
              created_by: values[7],
              created_at: values[8],
              updated_at: values[8],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM org_custom_rules')) {
        return {
          rows: [
            {
              id: RULE_ID,
              org_id: ORG,
              title: 'Original title',
              category: 'Governance',
              requirement_text: 'Staff must obtain approval before external AI deployment.',
              keywords: ['approval'],
              severity: 'attention_required',
              enabled: true,
              created_by: USER,
              created_at: '2026-12-04T00:00:00.000Z',
              updated_at: '2026-12-04T00:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('UPDATE org_custom_rules')) {
        return {
          rows: [
            {
              id: RULE_ID,
              org_id: ORG,
              title: values[2],
              category: values[3],
              requirement_text: values[4],
              keywords: values[5],
              severity: values[6],
              enabled: values[7],
              created_by: USER,
              created_at: '2026-12-04T00:00:00.000Z',
              updated_at: values[8],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('DELETE FROM org_custom_rules')) {
        return { rows: [{ id: RULE_ID }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    await expect(
      createOrgCustomRule(query, {
        orgId: ORG,
        actorUserId: USER,
        actorRole: 'viewer',
        title: 'Blocked rule',
        requirementText: 'Viewer must not be permitted to create rules.',
      }),
    ).rejects.toBeInstanceOf(AuthError);

    await expect(
      createOrgCustomRule(query, {
        orgId: ORG,
        actorUserId: USER,
        actorRole: 'contributor',
        title: 'ab',
        requirementText: 'Too short title should fail validation cleanly.',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const created = await createOrgCustomRule(query, {
      orgId: ORG,
      actorUserId: USER,
      actorRole: 'contributor',
      title: 'Require CISO sign-off',
      category: 'Security',
      requirementText: 'All external generative AI vendors must receive CISO sign-off.',
      keywords: ['CISO', 'ciso', 'vendor'],
    });
    expect(created.keywords).toEqual(['CISO', 'vendor']);

    const updated = await updateOrgCustomRule(query, {
      orgId: ORG,
      ruleId: RULE_ID,
      actorRole: 'contributor',
      patch: { enabled: false, title: 'Require CISO and legal sign-off' },
    });
    expect(updated?.enabled).toBe(false);
    expect(updated?.title).toBe('Require CISO and legal sign-off');

    await expect(
      deleteOrgCustomRule(query, {
        orgId: ORG,
        ruleId: RULE_ID,
        actorRole: 'contributor',
      }),
    ).rejects.toBeInstanceOf(AuthError);

    await expect(
      deleteOrgCustomRule(query, {
        orgId: ORG,
        ruleId: RULE_ID,
        actorRole: 'auditor',
      }),
    ).resolves.toBe(true);
    expect(writes).toEqual([
      'INSERT INTO',
      'UPDATE org_custom_rules',
      'DELETE FROM',
    ]);
  });
});

describe('review-store archived protection, review persistence, and gap routing', () => {
  it('blocks creating a review or mutating a finding on an archived assessment with ConflictError (409)', async () => {
    const writes: string[] = [];
    const query = (async (sql: string) => {
      if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) {
        writes.push(sql);
      }
      if (sql.includes('FROM document_review_findings f')) {
        return {
          rows: [
            {
              id: FINDING_ID,
              org_id: ORG,
              review_id: REVIEW_ID,
              assessment_id: ASSESSMENT,
              severity: 'attention_required',
              disposition: 'open',
              disposition_note: '',
              source_kind: 'obligation',
              title: SAMPLE_FINDING.title,
              rationale: SAMPLE_FINDING.rationale,
              matched_excerpt: SAMPLE_FINDING.matchedExcerpt,
              paragraph_number: 1,
              policy_id: SAMPLE_FINDING.policyId,
              policy_title: SAMPLE_FINDING.policyTitle,
              obligation_id: SAMPLE_FINDING.obligationId,
              custom_rule_id: null,
              source_quote: SAMPLE_FINDING.sourceQuote,
              source_locator: SAMPLE_FINDING.sourceLocator,
              source_url: SAMPLE_FINDING.sourceUrl,
              source_content_hash: SAMPLE_FINDING.sourceContentHash,
              suggested_action: SAMPLE_FINDING.suggestedAction,
              linked_response_id: null,
              updated_by: null,
              created_at: '2026-12-04T01:00:00.000Z',
              updated_at: '2026-12-04T01:00:00.000Z',
              assessment_status: 'archived',
              document_name: 'draft.md',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM assessments')) {
        return { rows: [{ id: ASSESSMENT, status: 'archived' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    await expect(
      createDocumentReview(query, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        actorUserId: USER,
        actorRole: 'owner',
        documentName: 'draft.md',
        sourceFormat: 'md',
        documentHash: 'e'.repeat(64),
        wordCount: 50,
        paragraphCount: 2,
        searchMode: 'lexical',
        findings: [SAMPLE_FINDING],
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      updateFindingDisposition(query, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        reviewId: REVIEW_ID,
        findingId: FINDING_ID,
        actorUserId: USER,
        actorRole: 'owner',
        disposition: 'routed_to_gap',
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(writes).toEqual([]);
  });

  it('rejects contributor routing when the linked obligation is in drift_review_required or auditor-attested', async () => {
    for (const protectedStatus of [
      'drift_review_required',
      'evidence_recorded',
      'not_applicable_documented',
    ] as const) {
      const writes: string[] = [];
      const query = (async (sql: string) => {
        if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) {
          writes.push(sql);
        }
        if (sql.includes('FROM document_review_findings f')) {
          return {
            rows: [
              {
                id: FINDING_ID,
                org_id: ORG,
                review_id: REVIEW_ID,
                assessment_id: ASSESSMENT,
                severity: 'attention_required',
                disposition: 'open',
                disposition_note: '',
                source_kind: 'obligation',
                title: SAMPLE_FINDING.title,
                rationale: SAMPLE_FINDING.rationale,
                matched_excerpt: SAMPLE_FINDING.matchedExcerpt,
                paragraph_number: 1,
                policy_id: SAMPLE_FINDING.policyId,
                policy_title: SAMPLE_FINDING.policyTitle,
                obligation_id: SAMPLE_FINDING.obligationId,
                custom_rule_id: null,
                source_quote: SAMPLE_FINDING.sourceQuote,
                source_locator: SAMPLE_FINDING.sourceLocator,
                source_url: SAMPLE_FINDING.sourceUrl,
                source_content_hash: SAMPLE_FINDING.sourceContentHash,
                suggested_action: SAMPLE_FINDING.suggestedAction,
                linked_response_id: null,
                updated_by: null,
                created_at: '2026-12-04T01:00:00.000Z',
                updated_at: '2026-12-04T01:00:00.000Z',
                assessment_status: 'active',
                document_name: 'draft.md',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM obligation_responses r')) {
          return {
            rows: [
              {
                id: RESPONSE_ID,
                org_id: ORG,
                assessment_id: ASSESSMENT,
                policy_id: SAMPLE_FINDING.policyId,
                obligation_id: SAMPLE_FINDING.obligationId,
                readiness_status: protectedStatus,
                control_ref: 'AI-01',
                priority: 'medium',
                remediation_plan: '',
                owner_name: 'GC',
                control_notes: '',
                evidence_links: [],
                due_date: null,
                pinned_policy_revision_hash: 'r'.repeat(64),
                pinned_source_content_hash: 'a'.repeat(64),
                attested_by: USER,
                attested_by_email: 'auditor@firm.com.au',
                attested_at: '2026-12-04T00:00:00.000Z',
                updated_at: '2026-12-04T01:00:00.000Z',
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }) as unknown as DbQuery;

      await expect(
        updateFindingDisposition(query, {
          orgId: ORG,
          assessmentId: ASSESSMENT,
          reviewId: REVIEW_ID,
          findingId: FINDING_ID,
          actorUserId: USER,
          actorRole: 'contributor',
          disposition: 'routed_to_gap',
        }),
      ).rejects.toBeInstanceOf(AuthError);
      expect(writes).toEqual([]);
    }
  });

  it('persists a document review with findings and routes an obligation finding to the Gap Register with an attestation event', async () => {
    const executedSql: string[] = [];
    let currentResponseStatus = 'not_assessed';
    let currentRemediationPlan = '';

    const query = (async (sql: string, values: unknown[] = []) => {
      executedSql.push(sql);

      if (sql.includes('SELECT id, status') && sql.includes('FROM assessments')) {
        return { rows: [{ id: ASSESSMENT, status: 'active' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO document_reviews')) {
        return {
          rows: [
            {
              id: REVIEW_ID,
              org_id: values[0],
              assessment_id: values[1],
              document_name: values[2],
              document_type: values[3],
              source_format: values[4],
              document_hash: values[5],
              word_count: values[6],
              paragraph_count: values[7],
              search_mode: values[8],
              summary_counts_json: JSON.parse(String(values[9])),
              created_by: values[10],
              created_at: values[11],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO document_review_findings')) {
        return {
          rows: [
            {
              id: FINDING_ID,
              org_id: ORG,
              review_id: REVIEW_ID,
              assessment_id: ASSESSMENT,
              severity: SAMPLE_FINDING.severity,
              disposition: 'open',
              disposition_note: '',
              source_kind: SAMPLE_FINDING.sourceKind,
              title: SAMPLE_FINDING.title,
              rationale: SAMPLE_FINDING.rationale,
              matched_excerpt: SAMPLE_FINDING.matchedExcerpt,
              paragraph_number: SAMPLE_FINDING.paragraphNumber,
              policy_id: SAMPLE_FINDING.policyId,
              policy_title: SAMPLE_FINDING.policyTitle,
              obligation_id: SAMPLE_FINDING.obligationId,
              custom_rule_id: null,
              source_quote: SAMPLE_FINDING.sourceQuote,
              source_locator: SAMPLE_FINDING.sourceLocator,
              source_url: SAMPLE_FINDING.sourceUrl,
              source_content_hash: SAMPLE_FINDING.sourceContentHash,
              suggested_action: SAMPLE_FINDING.suggestedAction,
              linked_response_id: null,
              updated_by: null,
              created_at: '2026-12-04T02:00:00.000Z',
              updated_at: '2026-12-04T02:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM document_review_findings f')) {
        return {
          rows: [
            {
              id: FINDING_ID,
              org_id: ORG,
              review_id: REVIEW_ID,
              assessment_id: ASSESSMENT,
              severity: 'attention_required',
              disposition: 'open',
              disposition_note: '',
              source_kind: 'obligation',
              title: SAMPLE_FINDING.title,
              rationale: SAMPLE_FINDING.rationale,
              matched_excerpt: SAMPLE_FINDING.matchedExcerpt,
              paragraph_number: 1,
              policy_id: SAMPLE_FINDING.policyId,
              policy_title: SAMPLE_FINDING.policyTitle,
              obligation_id: SAMPLE_FINDING.obligationId,
              custom_rule_id: null,
              source_quote: SAMPLE_FINDING.sourceQuote,
              source_locator: SAMPLE_FINDING.sourceLocator,
              source_url: SAMPLE_FINDING.sourceUrl,
              source_content_hash: SAMPLE_FINDING.sourceContentHash,
              suggested_action: SAMPLE_FINDING.suggestedAction,
              linked_response_id: null,
              updated_by: null,
              created_at: '2026-12-04T02:00:00.000Z',
              updated_at: '2026-12-04T02:00:00.000Z',
              assessment_status: 'active',
              document_name: 'court-draft.docx',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM obligation_responses r')) {
        return {
          rows: [
            {
              id: RESPONSE_ID,
              org_id: ORG,
              assessment_id: ASSESSMENT,
              policy_id: SAMPLE_FINDING.policyId,
              obligation_id: SAMPLE_FINDING.obligationId,
              readiness_status: currentResponseStatus,
              control_ref: 'AI-01',
              priority: 'medium',
              remediation_plan: currentRemediationPlan,
              owner_name: 'GC',
              control_notes: '',
              evidence_links: [],
              due_date: null,
              pinned_policy_revision_hash: 'r'.repeat(64),
              pinned_source_content_hash: 'a'.repeat(64),
              attested_by: null,
              attested_by_email: null,
              attested_at: null,
              updated_at: '2026-12-04T01:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('UPDATE obligation_responses')) {
        currentResponseStatus = 'gap_identified';
        currentRemediationPlan = String(values[4]);
        return {
          rows: [
            {
              id: RESPONSE_ID,
              org_id: ORG,
              assessment_id: ASSESSMENT,
              policy_id: SAMPLE_FINDING.policyId,
              obligation_id: SAMPLE_FINDING.obligationId,
              readiness_status: 'gap_identified',
              control_ref: 'AI-01',
              priority: values[3],
              remediation_plan: currentRemediationPlan,
              owner_name: 'GC',
              control_notes: '',
              evidence_links: [],
              due_date: null,
              pinned_policy_revision_hash: 'r'.repeat(64),
              pinned_source_content_hash: 'a'.repeat(64),
              attested_by: null,
              attested_by_email: null,
              attested_at: null,
              updated_at: values[5],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO attestation_events')) {
        return {
          rows: [
            {
              id: EVENT_ID,
              response_id: values[1],
              actor_email: 'contributor@firm.com.au',
              previous_status: values[3],
              new_status: 'gap_identified',
              note: values[4],
              source_content_hash: values[5],
              created_at: '2026-12-04T02:05:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('UPDATE document_review_findings')) {
        return {
          rows: [
            {
              id: FINDING_ID,
              org_id: ORG,
              review_id: REVIEW_ID,
              assessment_id: ASSESSMENT,
              severity: 'attention_required',
              disposition: values[4],
              disposition_note: values[5],
              source_kind: 'obligation',
              title: SAMPLE_FINDING.title,
              rationale: SAMPLE_FINDING.rationale,
              matched_excerpt: SAMPLE_FINDING.matchedExcerpt,
              paragraph_number: 1,
              policy_id: SAMPLE_FINDING.policyId,
              policy_title: SAMPLE_FINDING.policyTitle,
              obligation_id: SAMPLE_FINDING.obligationId,
              custom_rule_id: null,
              source_quote: SAMPLE_FINDING.sourceQuote,
              source_locator: SAMPLE_FINDING.sourceLocator,
              source_url: SAMPLE_FINDING.sourceUrl,
              source_content_hash: SAMPLE_FINDING.sourceContentHash,
              suggested_action: SAMPLE_FINDING.suggestedAction,
              linked_response_id: values[6],
              updated_by: values[7],
              created_at: '2026-12-04T02:00:00.000Z',
              updated_at: values[8],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT severity, disposition')) {
        return {
          rows: [{ severity: 'attention_required', disposition: 'routed_to_gap' }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    const created = await createDocumentReview(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
      actorUserId: USER,
      actorEmail: 'contributor@firm.com.au',
      actorRole: 'contributor',
      documentName: 'court-draft.docx',
      documentType: 'court_submission',
      sourceFormat: 'docx',
      documentHash: 'e'.repeat(64),
      wordCount: 420,
      paragraphCount: 9,
      searchMode: 'hybrid',
      findings: [SAMPLE_FINDING],
    });

    expect(created).not.toBeNull();
    expect(created?.findings).toHaveLength(1);
    expect(created?.summaryCounts.attentionRequired).toBe(1);

    const routed = await routeFindingToGap(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
      reviewId: REVIEW_ID,
      findingId: FINDING_ID,
      actorUserId: USER,
      actorEmail: 'contributor@firm.com.au',
      actorRole: 'contributor',
      dispositionNote: 'Escalate to litigation partner for redraft.',
    });

    expect(routed).not.toBeNull();
    expect(routed?.finding.disposition).toBe('routed_to_gap');
    expect(routed?.finding.linkedResponseId).toBe(RESPONSE_ID);
    expect(routed?.routedResponse?.readinessStatus).toBe('gap_identified');
    expect(routed?.routedResponse?.priority).toBe('high');
    expect(routed?.routedResponse?.remediationPlan).toContain('court-draft.docx');
    expect(routed?.attestationEvent?.previousStatus).toBe('not_assessed');
    expect(routed?.attestationEvent?.newStatus).toBe('gap_identified');
    expect(routed?.summaryCounts.routedToGap).toBe(1);
    expect(routed?.summaryCounts.open).toBe(0);
    expect(executedSql.some((s) => s.includes('UPDATE obligation_responses'))).toBe(true);
    expect(executedSql.some((s) => s.includes('INSERT INTO attestation_events'))).toBe(true);
  });

  it('rejects viewer role on review creation and finding updates', async () => {
    const noopQuery = (async () => ({ rows: [], rowCount: 0 })) as unknown as DbQuery;

    await expect(
      createDocumentReview(noopQuery, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        actorUserId: USER,
        actorRole: 'viewer',
        documentName: 'draft.txt',
        sourceFormat: 'txt',
        documentHash: 'a'.repeat(64),
        wordCount: 10,
        paragraphCount: 1,
        searchMode: 'lexical',
        findings: [],
      }),
    ).rejects.toBeInstanceOf(AuthError);

    await expect(
      updateFindingDisposition(noopQuery, {
        orgId: ORG,
        assessmentId: ASSESSMENT,
        reviewId: REVIEW_ID,
        findingId: FINDING_ID,
        actorUserId: USER,
        actorRole: 'viewer',
        disposition: 'dismissed_with_note',
        dispositionNote: 'Reviewed',
      }),
    ).rejects.toBeInstanceOf(AuthError);
  });

  it('inserts an obligation_responses row when routing an unseeded obligation and skips routing on dismissed_with_note', async () => {
    const executedSql: string[] = [];
    const query = (async (sql: string, values: unknown[] = []) => {
      executedSql.push(sql);

      if (sql.includes('FROM document_review_findings f')) {
        return {
          rows: [
            {
              id: FINDING_ID,
              org_id: ORG,
              review_id: REVIEW_ID,
              assessment_id: ASSESSMENT,
              severity: 'attention_required',
              disposition: 'open',
              disposition_note: '',
              source_kind: 'obligation',
              title: SAMPLE_FINDING.title,
              rationale: SAMPLE_FINDING.rationale,
              matched_excerpt: SAMPLE_FINDING.matchedExcerpt,
              paragraph_number: 1,
              policy_id: SAMPLE_FINDING.policyId,
              policy_title: SAMPLE_FINDING.policyTitle,
              obligation_id: SAMPLE_FINDING.obligationId,
              custom_rule_id: null,
              source_quote: SAMPLE_FINDING.sourceQuote,
              source_locator: SAMPLE_FINDING.sourceLocator,
              source_url: SAMPLE_FINDING.sourceUrl,
              source_content_hash: SAMPLE_FINDING.sourceContentHash,
              suggested_action: SAMPLE_FINDING.suggestedAction,
              linked_response_id: null,
              updated_by: null,
              created_at: '2026-12-04T02:00:00.000Z',
              updated_at: '2026-12-04T02:00:00.000Z',
              assessment_status: 'active',
              document_name: 'vendor-dpia.md',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM obligation_responses r')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('INSERT INTO obligation_responses')) {
        return {
          rows: [
            {
              id: RESPONSE_ID,
              org_id: ORG,
              assessment_id: ASSESSMENT,
              policy_id: SAMPLE_FINDING.policyId,
              obligation_id: SAMPLE_FINDING.obligationId,
              readiness_status: 'gap_identified',
              control_ref: null,
              priority: values[4],
              remediation_plan: values[5],
              owner_name: null,
              control_notes: '',
              evidence_links: [],
              due_date: null,
              pinned_policy_revision_hash: values[6],
              pinned_source_content_hash: values[7],
              attested_by: null,
              attested_at: null,
              updated_at: values[8],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO attestation_events')) {
        return {
          rows: [
            {
              id: EVENT_ID,
              response_id: values[1],
              actor_email: 'contributor@firm.com.au',
              previous_status: values[3],
              new_status: 'gap_identified',
              note: values[4],
              source_content_hash: values[5],
              created_at: '2026-12-04T02:10:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('UPDATE document_review_findings')) {
        return {
          rows: [
            {
              id: FINDING_ID,
              org_id: ORG,
              review_id: REVIEW_ID,
              assessment_id: ASSESSMENT,
              severity: 'attention_required',
              disposition: values[4],
              disposition_note: values[5],
              source_kind: 'obligation',
              title: SAMPLE_FINDING.title,
              rationale: SAMPLE_FINDING.rationale,
              matched_excerpt: SAMPLE_FINDING.matchedExcerpt,
              paragraph_number: 1,
              policy_id: SAMPLE_FINDING.policyId,
              policy_title: SAMPLE_FINDING.policyTitle,
              obligation_id: SAMPLE_FINDING.obligationId,
              custom_rule_id: null,
              source_quote: SAMPLE_FINDING.sourceQuote,
              source_locator: SAMPLE_FINDING.sourceLocator,
              source_url: SAMPLE_FINDING.sourceUrl,
              source_content_hash: SAMPLE_FINDING.sourceContentHash,
              suggested_action: SAMPLE_FINDING.suggestedAction,
              linked_response_id: values[6],
              updated_by: values[7],
              created_at: '2026-12-04T02:00:00.000Z',
              updated_at: values[8],
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT severity, disposition')) {
        return {
          rows: [
            {
              severity: 'attention_required',
              disposition: executedSql.some((s) => s.includes('INSERT INTO obligation_responses'))
                ? 'routed_to_gap'
                : 'dismissed_with_note',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    const dismissed = await updateFindingDisposition(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
      reviewId: REVIEW_ID,
      findingId: FINDING_ID,
      actorUserId: USER,
      actorRole: 'contributor',
      disposition: 'dismissed_with_note',
      dispositionNote: 'Covered in separate court protocol annex.',
    });

    expect(dismissed?.finding.disposition).toBe('dismissed_with_note');
    expect(dismissed?.routedResponse).toBeNull();
    expect(dismissed?.attestationEvent).toBeNull();
    expect(dismissed?.summaryCounts.dismissedWithNote).toBe(1);
    expect(executedSql.some((s) => s.includes('obligation_responses'))).toBe(false);

    const routedUnseeded = await routeFindingToGap(query, {
      orgId: ORG,
      assessmentId: ASSESSMENT,
      reviewId: REVIEW_ID,
      findingId: FINDING_ID,
      actorUserId: USER,
      actorEmail: 'contributor@firm.com.au',
      actorRole: 'contributor',
    });

    expect(routedUnseeded?.routedResponse?.id).toBe(RESPONSE_ID);
    expect(routedUnseeded?.routedResponse?.readinessStatus).toBe('gap_identified');
    expect(routedUnseeded?.attestationEvent?.previousStatus).toBeNull();
    expect(routedUnseeded?.attestationEvent?.newStatus).toBe('gap_identified');
    expect(executedSql.some((s) => s.includes('INSERT INTO obligation_responses'))).toBe(true);
  });
});
