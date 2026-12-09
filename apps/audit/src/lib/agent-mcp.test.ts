import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiKeyAuthContext, ApiKeyScope } from './api-keys';
import type { AuditCatalog } from './catalog';
import type { DbQuery } from './db';
import type { RateLimitBinding } from './rate-limit';

const state = vi.hoisted(() => ({
  dbRun: null as null | ((fn: (query: DbQuery) => unknown) => unknown),
  limiter: null as RateLimitBinding | null,
  semanticEnv: null as Record<string, unknown> | null,
}));

vi.mock('./db', () => ({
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

import { GET as mcpGet, OPTIONS as mcpOptions, POST as mcpPost } from '@/app/mcp/route';
import {
  handleMcpJsonRpcRequest,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  MCP_TOOLS,
} from './agent-mcp';
import { hashApiKey } from './api-keys';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const KEY_ID = '33333333-3333-4333-8333-333333333333';
const ASSESSMENT_ID = '44444444-4444-4444-8444-444444444444';
const RESPONSE_ID = '55555555-5555-4555-8555-555555555555';
const REVIEW_ID = '66666666-6666-4666-8666-666666666666';
const FINDING_ID = '77777777-7777-4777-8777-777777777777';
const DRIFT_ID = '88888888-8888-4888-8888-888888888888';
const SYSTEM_ID = '99999999-9999-4999-8999-999999999999';
const RULE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TEST_TOKEN = `pa_live_${'b'.repeat(48)}`;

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
      themes: ['courts', 'generative-ai'],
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
      conditions: ['in court proceedings'],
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

function makeAuth(overrides: Partial<ApiKeyAuthContext> = {}): ApiKeyAuthContext {
  const allScopes: ApiKeyScope[] = [
    'read:assessments',
    'read:clauses',
    'read:drift',
    'read:systems',
    'write:reviews',
    'write:gaps',
  ];
  return {
    keyId: KEY_ID,
    orgId: ORG_ID,
    orgName: 'Harbour Legal',
    createdBy: USER_ID,
    role: 'contributor',
    scopes: allScopes,
    planTier: 'team',
    planStatus: 'active',
    keyPrefix: TEST_TOKEN.slice(0, 16),
    keyName: 'Agent Key',
    ...overrides,
  };
}

function makeSemanticEnv() {
  return {
    AI: {
      run: async (_model: string, inputs: { text: string[] }) => ({
        data: inputs.text.map(() => [0.5, 0.5, 0.5]),
      }),
    },
    VECTORIZE_CHUNKS: {
      query: async () => ({
        matches: [
          {
            id: 'chunk-nsw-15',
            score: 0.92,
            metadata: { policyId: 'nsw-sc-gen-23', locator: 'Paragraph 15' },
          },
        ],
      }),
    },
    CORPUS_R2: {
      get: async (key: string) =>
        key === 'chunks/v1/nsw-sc-gen-23.json'
          ? {
              text: async () =>
                JSON.stringify({
                  policyId: 'nsw-sc-gen-23',
                  policyTitle: 'Supreme Court of NSW Practice Note SC Gen 23',
                  sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
                  sourceContentHash: 'a'.repeat(64),
                  chunks: [
                    {
                      id: 'chunk-nsw-15',
                      policyId: 'nsw-sc-gen-23',
                      locator: 'Paragraph 15',
                      headingPath: ['Disclosure of AI use'],
                      clauseKind: 'obligation',
                      excerpt:
                        'Legal practitioners must disclose generative AI usage in written submissions where ordered.',
                      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
                      sourceContentHash: 'a'.repeat(64),
                    },
                  ],
                }),
            }
          : null,
    },
  };
}

function makeStandardDb(options: {
  keyHash?: string;
  plan?: string;
  role?: string;
  scopes?: string[];
  totalCalls?: number;
  docTriages?: number;
  recordedUsage?: Array<{ routeOrTool: string; metric: string }>;
} = {}): DbQuery {
  const recorded = options.recordedUsage ?? [];
  return (async (sql: string, values: readonly unknown[] = []) => {
    if (sql.includes('FROM api_keys k') && sql.includes('WHERE k.key_hash = $1')) {
      if (options.keyHash && values[0] === options.keyHash) {
        return {
          rows: [
            {
              id: KEY_ID,
              org_id: ORG_ID,
              org_name: 'Harbour Legal',
              created_by: USER_ID,
              name: 'Agent Key',
              key_prefix: TEST_TOKEN.slice(0, 16),
              key_hash: options.keyHash,
              role: options.role ?? 'contributor',
              scopes: options.scopes ?? [
                'read:assessments',
                'read:clauses',
                'read:drift',
                'read:systems',
                'write:reviews',
                'write:gaps',
              ],
              expires_at: null,
              revoked_at: null,
              plan: options.plan ?? 'team',
              plan_status: 'active',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('UPDATE api_keys SET last_used_at')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM api_usage_events')) {
      return {
        rows: [
          {
            total_calls: String(options.totalCalls ?? 10),
            doc_triages: String(options.docTriages ?? 2),
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('INSERT INTO api_usage_events')) {
      recorded.push({ routeOrTool: String(values[2]), metric: String(values[3]) });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM assessments a') && sql.includes('LEFT JOIN obligation_responses')) {
      return {
        rows: [
          {
            id: ASSESSMENT_ID,
            org_id: ORG_ID,
            title: 'Litigation AI Readiness',
            matter_or_system_ref: 'MAT-2026-01',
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
    if (sql.includes('FROM assessments a') && sql.includes('JOIN catalog_snapshots')) {
      return {
        rows: [
          {
            id: ASSESSMENT_ID,
            org_id: ORG_ID,
            title: 'Litigation AI Readiness',
            matter_or_system_ref: 'MAT-2026-01',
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
    if (sql.includes('FROM obligation_responses r') && !sql.includes('JOIN')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM obligation_responses r')) {
      return {
        rows: [
          {
            id: RESPONSE_ID,
            org_id: ORG_ID,
            assessment_id: ASSESSMENT_ID,
            policy_id: 'nsw-sc-gen-23',
            obligation_id: 'nsw-sc-gen-23-001',
            readiness_status: 'not_assessed',
            control_ref: 'CTRL-01',
            priority: 'high',
            remediation_plan: '',
            owner_name: 'General Counsel',
            control_notes: '',
            evidence_links: [],
            due_date: null,
            pinned_policy_revision_hash: 'r'.repeat(64),
            pinned_source_content_hash: 'a'.repeat(64),
            attested_by: null,
            attested_by_email: null,
            attested_at: null,
            updated_at: '2026-12-04T00:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM attestation_events')) {
      return { rows: [], rowCount: 0 };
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
              added: [{ locator: 'Paragraph 24', headingPath: ['Disclosure'], newExcerpt: 'New disclosure rule.' }],
              removed: [],
              modified: [],
            },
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
            org_id: ORG_ID,
            title: 'No client names in public LLMs',
            category: 'Confidentiality',
            requirement_text:
              'Staff must not paste confidential client names into public generative AI tools.',
            keywords: ['confidential client', 'public generative AI'],
            severity: 'attention_required',
            enabled: true,
            created_by: USER_ID,
            created_at: '2026-12-04T00:00:00.000Z',
            updated_at: '2026-12-04T00:00:00.000Z',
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
      const stride = 21;
      const count = Math.floor(values.length / stride);
      const rows = [];
      for (let i = 0; i < count; i += 1) {
        const base = i * stride;
        rows.push({
          id: i === 0 ? FINDING_ID : `77777777-7777-4777-8777-77777777777${i}`,
          org_id: values[base],
          review_id: values[base + 1],
          assessment_id: values[base + 2],
          severity: values[base + 3],
          disposition: values[base + 4],
          disposition_note: values[base + 5],
          source_kind: values[base + 6],
          title: values[base + 7],
          rationale: values[base + 8],
          matched_excerpt: values[base + 9],
          paragraph_number: values[base + 10],
          policy_id: values[base + 11],
          policy_title: values[base + 12],
          obligation_id: values[base + 13],
          custom_rule_id: values[base + 14],
          source_quote: values[base + 15],
          source_locator: values[base + 16],
          source_url: values[base + 17],
          source_content_hash: values[base + 18],
          suggested_action: values[base + 19],
          linked_response_id: null,
          updated_by: null,
          created_at: values[base + 20],
          updated_at: values[base + 20],
        });
      }
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM document_review_findings f')) {
      return {
        rows: [
          {
            id: FINDING_ID,
            org_id: ORG_ID,
            review_id: REVIEW_ID,
            assessment_id: ASSESSMENT_ID,
            severity: 'attention_required',
            disposition: 'open',
            disposition_note: '',
            source_kind: 'obligation',
            title: 'Must not use generative AI to generate affidavits',
            rationale: 'Permissive drafting found.',
            matched_excerpt: 'Staff may freely use generative AI to draft affidavits.',
            paragraph_number: 1,
            policy_id: 'nsw-sc-gen-23',
            policy_title: 'Supreme Court of NSW Practice Note SC Gen 23',
            obligation_id: 'nsw-sc-gen-23-001',
            custom_rule_id: null,
            source_quote: 'Generative AI must not be used to generate the content of affidavits.',
            source_locator: 'Paragraph 10',
            source_url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
            source_content_hash: 'a'.repeat(64),
            suggested_action: 'Route to Gap Register.',
            linked_response_id: null,
            updated_by: null,
            created_at: '2026-12-04T00:00:00.000Z',
            updated_at: '2026-12-04T00:00:00.000Z',
            assessment_status: 'active',
            document_name: 'draft.md',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('UPDATE obligation_responses')) {
      return {
        rows: [
          {
            id: RESPONSE_ID,
            org_id: ORG_ID,
            assessment_id: ASSESSMENT_ID,
            policy_id: 'nsw-sc-gen-23',
            obligation_id: 'nsw-sc-gen-23-001',
            readiness_status: 'gap_identified',
            control_ref: 'CTRL-01',
            priority: 'high',
            remediation_plan: String(values[4] ?? ''),
            owner_name: 'General Counsel',
            control_notes: '',
            evidence_links: [],
            due_date: null,
            pinned_policy_revision_hash: 'r'.repeat(64),
            pinned_source_content_hash: 'a'.repeat(64),
            attested_by: null,
            attested_by_email: null,
            attested_at: null,
            updated_at: '2026-12-04T02:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('INSERT INTO attestation_events')) {
      return {
        rows: [
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            response_id: RESPONSE_ID,
            actor_email: null,
            previous_status: 'not_assessed',
            new_status: 'gap_identified',
            note: String(values[4] ?? ''),
            source_content_hash: 'a'.repeat(64),
            created_at: '2026-12-04T02:00:00.000Z',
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
            org_id: ORG_ID,
            review_id: REVIEW_ID,
            assessment_id: ASSESSMENT_ID,
            severity: 'attention_required',
            disposition: 'routed_to_gap',
            disposition_note: String(values[5] ?? ''),
            source_kind: 'obligation',
            title: 'Must not use generative AI to generate affidavits',
            rationale: 'Permissive drafting found.',
            matched_excerpt: 'Staff may freely use generative AI to draft affidavits.',
            paragraph_number: 1,
            policy_id: 'nsw-sc-gen-23',
            policy_title: 'Supreme Court of NSW Practice Note SC Gen 23',
            obligation_id: 'nsw-sc-gen-23-001',
            custom_rule_id: null,
            source_quote: 'Generative AI must not be used to generate the content of affidavits.',
            source_locator: 'Paragraph 10',
            source_url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
            source_content_hash: 'a'.repeat(64),
            suggested_action: 'Route to Gap Register.',
            linked_response_id: RESPONSE_ID,
            updated_by: USER_ID,
            created_at: '2026-12-04T00:00:00.000Z',
            updated_at: '2026-12-04T02:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM document_review_findings') && sql.includes('SELECT severity, disposition')) {
      return {
        rows: [{ severity: 'attention_required', disposition: 'routed_to_gap' }],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM ai_systems') && sql.includes('JOIN ai_system_obligations')) {
      return {
        rows: [
          {
            system_id: SYSTEM_ID,
            system_name: 'Intake Triage Assistant',
            policy_id: 'nsw-sc-gen-23',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM ai_systems')) {
      return {
        rows: [
          {
            id: SYSTEM_ID,
            org_id: ORG_ID,
            assessment_id: ASSESSMENT_ID,
            name: 'Intake Triage Assistant',
            vendor: 'Internal',
            model_or_platform: 'Claude',
            deployment_status: 'production',
            risk_tier: 'high',
            owner_name: 'General Counsel',
            owner_email: 'gc@harbour.example',
            data_classification: 'personal_information',
            uses_adm_app17: true,
            purpose_summary: 'Automated eligibility triage',
            last_reviewed_at: '2026-12-01T00:00:00.000Z',
            created_at: '2026-11-01T00:00:00.000Z',
            updated_at: '2026-12-04T00:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM ai_system_obligations')) {
      return {
        rows: [{ system_id: SYSTEM_ID, obligation_id: 'nsw-sc-gen-23-001' }],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM ai_system_reviews')) {
      return { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 0 };
  }) as unknown as DbQuery;
}

describe('stateless remote MCP engine & /mcp route', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    state.limiter = null;
    state.semanticEnv = makeSemanticEnv();
    state.dbRun = () => {
      throw new Error('database must not be reached');
    };
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('handles OPTIONS CORS, rejects GET with 405, and requires Bearer pa_live_ auth on POST /mcp', async () => {
    const optRes = await mcpOptions();
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('access-control-allow-methods')).toContain('POST');
    expect(optRes.headers.get('access-control-allow-headers')).toContain('Authorization');

    const getRes = await mcpGet();
    expect(getRes.status).toBe(405);

    const noAuthRes = await mcpPost(
      new Request('https://audit.policai.org/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
      }),
    );
    expect(noAuthRes.status).toBe(401);
  });

  it('enforces RATE_LIMIT_AUDIT_API on POST /mcp on Cloudflare Workers', async () => {
    const keyHash = await hashApiKey(TEST_TOKEN);
    const db = makeStandardDb({ keyHash });
    state.dbRun = (fn) => fn(db);
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
    state.limiter = {
      async limit() {
        return { success: false };
      },
    };

    const res = await mcpPost(
      new Request('https://audit.policai.org/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_TOKEN}`,
          'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.10',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('implements initialize (2025-06-18), notifications/initialized (202), and tools/list (8 tools)', async () => {
    const keyHash = await hashApiKey(TEST_TOKEN);
    const db = makeStandardDb({ keyHash });
    state.dbRun = (fn) => fn(db);

    const initRes = await mcpPost(
      new Request('https://audit.policai.org/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
      }),
    );
    expect(initRes.status).toBe(200);
    const initJson = await initRes.json();
    expect(initJson.result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(initJson.result.serverInfo).toEqual(MCP_SERVER_INFO);

    const notifyRes = await mcpPost(
      new Request('https://audit.policai.org/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      }),
    );
    expect(notifyRes.status).toBe(202);

    const listRes = await mcpPost(
      new Request('https://audit.policai.org/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      }),
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.result.tools).toHaveLength(MCP_TOOLS.length);
    expect(listJson.result.tools.map((t: { name: string }) => t.name)).toEqual([
      'audit_list_assessments',
      'audit_get_obligations',
      'audit_search_clauses_private',
      'audit_triage_document',
      'audit_list_drift_events',
      'audit_list_ai_systems',
      'audit_route_finding_to_gap',
      'audit_export_pack',
    ]);
  });

  it('executes all 8 MCP tools with provenance, zero outbound fetches on private triage/search, and usage recording', async () => {
    const recordedUsage: Array<{ routeOrTool: string; metric: string }> = [];
    const db = makeStandardDb({ recordedUsage });
    const run = <T,>(fn: (query: DbQuery) => Promise<T>) => fn(db);
    const auth = makeAuth();
    const semanticEnv = makeSemanticEnv();

    const callTool = (name: string, args: Record<string, unknown> = {}) =>
      handleMcpJsonRpcRequest({
        body: { jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args } },
        auth,
        runQuery: run,
        runTransaction: run,
        semanticEnv,
      });

    const assessments = await callTool('audit_list_assessments');
    expect(assessments.httpStatus).toBe(200);
    expect(
      (assessments.body?.result as { structuredContent: { total: number } }).structuredContent.total,
    ).toBe(1);

    const obligations = await callTool('audit_get_obligations', { assessmentId: ASSESSMENT_ID });
    const obContent = (
      obligations.body?.result as {
        structuredContent: {
          obligations: Array<{ verbatimQuote: string; sourceContentHash: string }>;
          notice: string;
        };
      }
    ).structuredContent;
    expect(obContent.obligations[0].verbatimQuote).toContain('affidavits');
    expect(obContent.obligations[0].sourceContentHash).toBe('a'.repeat(64));
    expect(obContent.notice).toMatch(/not legal advice/i);

    const search = await callTool('audit_search_clauses_private', {
      assessmentId: ASSESSMENT_ID,
      query: 'disclosure of generative AI in written submissions',
    });
    const searchContent = (
      search.body?.result as {
        structuredContent: { searchMode: string; hits: Array<{ locator: string }> };
      }
    ).structuredContent;
    expect(searchContent.searchMode).toBe('private_semantic');
    expect(searchContent.hits[0].locator).toBe('Paragraph 15');

    const triage = await callTool('audit_triage_document', {
      assessmentId: ASSESSMENT_ID,
      title: 'Confidential Litigation Draft',
      content: 'Lawyers may freely use generative AI to draft affidavits and paste confidential client names.',
    });
    expect(triage.httpStatus).toBe(200);
    const triageContent = (
      triage.body?.result as {
        structuredContent: {
          reviewId: string;
          searchMode: string;
          findings: unknown[];
          triageNotice: string;
        };
      }
    ).structuredContent;
    expect(triageContent.reviewId).toBe(REVIEW_ID);
    expect(triageContent.searchMode).toBe('hybrid');
    expect(triageContent.findings.length).toBeGreaterThanOrEqual(2);
    expect(triageContent.triageNotice).toMatch(/human review only/i);

    const drift = await callTool('audit_list_drift_events');
    const driftContent = (
      drift.body?.result as {
        structuredContent: { driftEvents: Array<{ diffSummary: { added: unknown[] } }> };
      }
    ).structuredContent;
    expect(driftContent.driftEvents[0].diffSummary.added).toHaveLength(1);

    const systems = await callTool('audit_list_ai_systems', { assessmentId: ASSESSMENT_ID });
    const systemsContent = (
      systems.body?.result as {
        structuredContent: { admApp17Count: number; driftImpact: { impactedSystemCount: number } };
      }
    ).structuredContent;
    expect(systemsContent.admApp17Count).toBe(1);
    expect(systemsContent.driftImpact.impactedSystemCount).toBe(1);

    const routed = await callTool('audit_route_finding_to_gap', {
      assessmentId: ASSESSMENT_ID,
      reviewId: REVIEW_ID,
      findingId: FINDING_ID,
      rationaleNote: 'Escalate permissive affidavit drafting',
    });
    expect(routed.httpStatus).toBe(200);
    expect(
      (routed.body?.result as { structuredContent: { readinessStatus: string } }).structuredContent
        .readinessStatus,
    ).toBe('gap_identified');

    const exported = await callTool('audit_export_pack', {
      assessmentId: ASSESSMENT_ID,
      format: 'markdown',
    });
    expect(
      (exported.body?.result as { structuredContent: { content: string } }).structuredContent
        .content,
    ).toContain('Supreme Court of NSW Practice Note SC Gen 23');

    expect(fetchSpy).not.toHaveBeenCalled();

    expect(recordedUsage).toEqual([
      { routeOrTool: 'audit_list_assessments', metric: 'mcp_call' },
      { routeOrTool: 'audit_get_obligations', metric: 'mcp_call' },
      { routeOrTool: 'audit_search_clauses_private', metric: 'clause_search' },
      { routeOrTool: 'audit_triage_document', metric: 'doc_triage' },
      { routeOrTool: 'audit_list_drift_events', metric: 'mcp_call' },
      { routeOrTool: 'audit_list_ai_systems', metric: 'mcp_call' },
      { routeOrTool: 'audit_route_finding_to_gap', metric: 'mcp_call' },
      { routeOrTool: 'audit_export_pack', metric: 'mcp_call' },
    ]);
  });

  it('enforces Human-Attestation Guardrail, viewer read-only limits, and monthly quota 429', async () => {
    const db = makeStandardDb();
    const run = <T,>(fn: (query: DbQuery) => Promise<T>) => fn(db);

    for (const forbiddenStatus of ['evidence_recorded', 'not_applicable_documented']) {
      const blocked = await handleMcpJsonRpcRequest({
        body: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'audit_route_finding_to_gap',
            arguments: {
              assessmentId: ASSESSMENT_ID,
              reviewId: REVIEW_ID,
              findingId: FINDING_ID,
              targetStatus: forbiddenStatus,
            },
          },
        },
        auth: makeAuth({ role: 'contributor' }),
        runQuery: run,
        runTransaction: run,
      });
      expect(blocked.httpStatus).toBe(403);
      expect((blocked.body?.error as { message: string }).message).toMatch(
        /Human-Attestation Guardrail/i,
      );
    }

    const viewerTriage = await handleMcpJsonRpcRequest({
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'audit_triage_document',
          arguments: {
            assessmentId: ASSESSMENT_ID,
            content: 'Draft policy text.',
          },
        },
      },
      auth: makeAuth({ role: 'viewer', scopes: ['read:assessments', 'write:reviews'] }),
      runQuery: run,
      runTransaction: run,
    });
    expect(viewerTriage.httpStatus).toBe(403);

    const exhaustedDb = makeStandardDb({ totalCalls: 1000, docTriages: 25 });
    const exhaustedRun = <T,>(fn: (query: DbQuery) => Promise<T>) => fn(exhaustedDb);
    const overQuota = await handleMcpJsonRpcRequest({
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'audit_list_assessments', arguments: {} },
      },
      auth: makeAuth({ planTier: 'practitioner' }),
      runQuery: exhaustedRun,
      runTransaction: exhaustedRun,
    });
    expect(overQuota.httpStatus).toBe(429);
    expect((overQuota.body?.error as { code: number }).code).toBe(-32029);
  });
});
