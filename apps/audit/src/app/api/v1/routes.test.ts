import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditCatalog } from '@/lib/catalog';
import type { DbQuery } from '@/lib/db';
import type { RateLimitBinding } from '@/lib/rate-limit';

const state = vi.hoisted(() => ({
  dbRun: null as null | ((fn: (query: DbQuery) => unknown) => unknown),
  limiter: null as RateLimitBinding | null,
  semanticEnv: null as Record<string, unknown> | null,
}));

vi.mock('@/lib/db', () => ({
  withDb: (fn: (query: DbQuery) => unknown) => state.dbRun!(fn),
  withDbTransaction: (fn: (query: DbQuery) => unknown) => state.dbRun!(fn),
}));

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: {
      RATE_LIMIT_AUDIT_API: state.limiter ?? undefined,
      ...(state.semanticEnv ?? {}),
    },
  }),
}));

import { hashApiKey } from '@/lib/api-keys';
import { GET as getAssessments } from './assessments/route';
import { GET as getDrift } from './drift/route';
import { GET as getReviews, POST as postReview } from './reviews/route';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const KEY_ID = '33333333-3333-4333-8333-333333333333';
const ASSESSMENT_ID = '44444444-4444-4444-8444-444444444444';
const REVIEW_ID = '66666666-6666-4666-8666-666666666666';
const DRIFT_ID = '88888888-8888-4888-8888-888888888888';
const TOKEN = `pa_live_${'c'.repeat(48)}`;

const SAMPLE_CATALOG: AuditCatalog = {
  catalogVersion: 'cat-2026-12-04',
  generatedAt: '2026-12-04T00:00:00.000Z',
  policies: [
    {
      id: 'nsw-sc-gen-23',
      title: 'Supreme Court of NSW Practice Note SC Gen 23',
      jurisdiction: 'nsw',
      type: 'practice_note',
      status: 'active',
      themes: ['courts'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      revisionHash: 'r'.repeat(64),
      sourceContentHash: 'a'.repeat(64),
    },
  ],
  ruleScopes: [
    {
      policyId: 'nsw-sc-gen-23',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['legal_practitioners'],
    },
  ],
  obligations: [
    {
      id: 'nsw-sc-gen-23-001',
      policyId: 'nsw-sc-gen-23',
      domain: 'courts',
      actor: 'legal_practitioners',
      modality: 'prohibited',
      action: 'Must not use generative AI to generate the content of affidavits',
      conditions: [],
      exceptions: [],
      topics: ['affidavits', 'generative AI'],
      source: {
        url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
        contentHash: 'a'.repeat(64),
        locator: 'Paragraph 10',
        quote: 'Generative AI must not be used to generate the content of affidavits.',
      },
    },
  ],
};

describe('/api/v1/* versioned REST endpoints', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    state.limiter = null;
    state.semanticEnv = null;
    state.dbRun = () => {
      throw new Error('database must not be reached');
    };
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('returns 401 without Bearer auth across /api/v1/assessments, /drift, and /reviews', async () => {
    const resList = await Promise.all([
      getAssessments(new Request('https://audit.policai.org/api/v1/assessments')),
      getDrift(new Request('https://audit.policai.org/api/v1/drift')),
      getReviews(
        new Request(`https://audit.policai.org/api/v1/reviews?assessmentId=${ASSESSMENT_ID}`),
      ),
      postReview(
        new Request('https://audit.policai.org/api/v1/reviews', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ assessmentId: ASSESSMENT_ID, content: 'Draft' }),
        }),
      ),
    ]);

    for (const res of resList) {
      expect(res.status).toBe(401);
    }
  });

  it('serves org-scoped assessments, drift diffs, and zero-outbound-fetch private document triage', async () => {
    const keyHash = await hashApiKey(TOKEN);
    const recordedMetrics: string[] = [];

    state.dbRun = (fn) =>
      fn((async (sql: string, values: readonly unknown[] = []) => {
        if (sql.includes('FROM api_keys k') && sql.includes('WHERE k.key_hash = $1')) {
          if (values[0] !== keyHash) return { rows: [], rowCount: 0 };
          return {
            rows: [
              {
                id: KEY_ID,
                org_id: ORG_ID,
                org_name: 'Harbour Legal',
                created_by: USER_ID,
                name: 'REST Key',
                key_prefix: TOKEN.slice(0, 16),
                key_hash: keyHash,
                role: 'contributor',
                scopes: ['read:assessments', 'read:drift', 'write:reviews'],
                expires_at: null,
                revoked_at: null,
                plan: 'team',
                plan_status: 'active',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('UPDATE api_keys SET last_used_at')) {
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM api_usage_events')) {
          return { rows: [{ total_calls: '5', doc_triages: '1' }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO api_usage_events')) {
          recordedMetrics.push(String(values[3]));
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM assessments a') && sql.includes('LEFT JOIN obligation_responses')) {
          return {
            rows: [
              {
                id: ASSESSMENT_ID,
                org_id: ORG_ID,
                title: 'Litigation AI Readiness',
                matter_or_system_ref: null,
                audiences: ['legal_practitioners'],
                jurisdictions: ['nsw'],
                selected_policy_ids: ['nsw-sc-gen-23'],
                catalog_version: SAMPLE_CATALOG.catalogVersion,
                status: 'active',
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-04T00:00:00.000Z',
                total: '1',
                evidence_recorded: '0',
                gap_identified: '0',
                not_applicable_documented: '0',
                drift_review_required: '0',
                not_assessed: '1',
                overdue_gaps: '0',
                unacknowledged_drifts: '1',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM drift_events d')) {
          return {
            rows: [
              {
                id: DRIFT_ID,
                assessment_id: ASSESSMENT_ID,
                assessment_title: 'Litigation AI Readiness',
                policy_id: 'nsw-sc-gen-23',
                previous_revision_hash: 'r'.repeat(64),
                new_revision_hash: 's'.repeat(64),
                previous_source_hash: 'a'.repeat(64),
                new_source_hash: 'b'.repeat(64),
                affected_obligation_count: 1,
                detected_at: '2026-12-04T01:00:00.000Z',
                acknowledged_at: null,
                acknowledged_by_email: null,
                diff_summary_json: {
                  policyId: 'nsw-sc-gen-23',
                  previousSourceHash: 'a'.repeat(64),
                  newSourceHash: 'b'.repeat(64),
                  generatedAt: '2026-12-04T01:00:00.000Z',
                  added: [],
                  removed: [],
                  modified: [{ locator: 'Paragraph 10', headingPath: ['Affidavits'] }],
                },
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM assessments a') && sql.includes('JOIN catalog_snapshots')) {
          return {
            rows: [
              {
                id: ASSESSMENT_ID,
                org_id: ORG_ID,
                title: 'Litigation AI Readiness',
                matter_or_system_ref: null,
                audiences: ['legal_practitioners'],
                jurisdictions: ['nsw'],
                selected_policy_ids: ['nsw-sc-gen-23'],
                catalog_version: SAMPLE_CATALOG.catalogVersion,
                status: 'active',
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-04T00:00:00.000Z',
                payload: SAMPLE_CATALOG,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('SELECT id, status') && sql.includes('FROM assessments')) {
          return { rows: [{ id: ASSESSMENT_ID, status: 'active' }], rowCount: 1 };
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
                id: '77777777-7777-4777-8777-777777777777',
                org_id: values[0],
                review_id: values[1],
                assessment_id: values[2],
                severity: values[3],
                disposition: values[4],
                disposition_note: values[5],
                source_kind: values[6],
                title: values[7],
                rationale: values[8],
                matched_excerpt: values[9],
                paragraph_number: values[10],
                policy_id: values[11],
                policy_title: values[12],
                obligation_id: values[13],
                custom_rule_id: values[14],
                source_quote: values[15],
                source_locator: values[16],
                source_url: values[17],
                source_content_hash: values[18],
                suggested_action: values[19],
                linked_response_id: null,
                updated_by: null,
                created_at: values[20],
                updated_at: values[20],
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }) as unknown as DbQuery);

    const assessmentsRes = await getAssessments(
      new Request('https://audit.policai.org/api/v1/assessments', {
        headers: { Authorization: `Bearer ${TOKEN}` },
      }),
    );
    expect(assessmentsRes.status).toBe(200);
    const assessmentsBody = await assessmentsRes.json();
    expect(assessmentsBody.total).toBe(1);
    expect(assessmentsBody.notice).toMatch(/not legal advice/i);

    const driftRes = await getDrift(
      new Request('https://audit.policai.org/api/v1/drift?unacknowledgedOnly=true', {
        headers: { Authorization: `Bearer ${TOKEN}` },
      }),
    );
    expect(driftRes.status).toBe(200);
    const driftBody = await driftRes.json();
    expect(driftBody.driftEvents[0].diffSummary.modified).toHaveLength(1);

    const reviewRes = await postReview(
      new Request('https://audit.policai.org/api/v1/reviews', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          assessmentId: ASSESSMENT_ID,
          title: 'Private Policy Draft',
          content: 'Staff may freely use generative AI to draft affidavits.',
        }),
      }),
    );
    expect(reviewRes.status).toBe(201);
    const reviewBody = await reviewRes.json();
    expect(reviewBody.reviewId).toBe(REVIEW_ID);
    expect(reviewBody.findings.length).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(recordedMetrics).toEqual(['mcp_call', 'mcp_call', 'doc_triage']);
  });
});
