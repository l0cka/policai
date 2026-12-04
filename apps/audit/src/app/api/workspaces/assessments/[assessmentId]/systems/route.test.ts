import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrgRole, SessionContext } from '@/lib/auth';
import type { AuditCatalog } from '@/lib/catalog';
import type { DbQuery } from '@/lib/db';
import type { RateLimitBinding } from '@/lib/rate-limit';

const state = vi.hoisted(() => ({
  session: null as SessionContext | null,
  dbRun: null as null | ((fn: (query: DbQuery) => unknown) => unknown),
  limiter: null as RateLimitBinding | null,
}));

vi.mock('@/lib/db', () => ({
  withDb: (fn: (query: DbQuery) => unknown) => state.dbRun!(fn),
  withDbTransaction: (fn: (query: DbQuery) => unknown) => state.dbRun!(fn),
}));

vi.mock('@/lib/session', () => ({
  getCurrentSession: async () => state.session,
}));

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: {
      RATE_LIMIT_AUDIT_API: state.limiter ?? undefined,
    },
  }),
}));

import { DELETE as deleteSystem, PATCH as patchSystem } from './[systemId]/route';
import { GET as getSystems, POST as postSystem } from './route';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const ASSESSMENT_ID = '33333333-3333-4333-8333-333333333333';
const SYSTEM_ID = '44444444-4444-4444-8444-444444444444';
const REVIEW_ID = '55555555-5555-4555-8555-555555555555';

const SAMPLE_CATALOG: AuditCatalog = {
  catalogVersion: 'cat-2026-12-04',
  generatedAt: '2026-12-04T00:00:00.000Z',
  policies: [
    {
      id: 'federal-court-gpn-ai',
      title: 'GPN-AI — Use of Generative Artificial Intelligence',
      jurisdiction: 'federal',
      type: 'practice_note',
      status: 'active',
      themes: ['courts-tribunals', 'generative-ai'],
      sourceUrl: 'https://www.fedcourt.gov.au/gpn-ai',
      revisionHash: 'r'.repeat(64),
      sourceContentHash: 'a'.repeat(64),
    },
    {
      id: 'oaic-guidance-commercial-ai-products',
      title: 'OAIC guidance on privacy and the use of commercially available AI products',
      jurisdiction: 'federal',
      type: 'guideline',
      status: 'active',
      themes: ['privacy-data'],
      sourceUrl: 'https://www.oaic.gov.au/commercial-ai',
      revisionHash: 'b'.repeat(64),
      sourceContentHash: 'c'.repeat(64),
    },
  ],
  ruleScopes: [],
  obligations: [],
};

function makeSession(role: OrgRole): SessionContext {
  const org: SessionContext['activeOrg'] = {
    id: ORG_ID,
    name: 'Southern Cross Legal',
    slug: 'southern-cross-legal',
    abn: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    plan: 'team',
    planStatus: 'active',
    billingInterval: 'month',
    seatLimit: 10,
    role,
  };
  return {
    sessionId: 'sess-systems-1',
    user: {
      id: USER_ID,
      email: `${role}@southerncross.example`,
      displayName: null,
    },
    activeOrg: org,
    role,
    orgs: [org],
  };
}

function jsonRequest(path: string, body: string, method = 'POST'): Request {
  return new Request(`https://audit.policai.org${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: 'https://audit.policai.org',
    },
    body,
  });
}

function deleteRequest(path: string): Request {
  return new Request(`https://audit.policai.org${path}`, {
    method: 'DELETE',
    headers: { origin: 'https://audit.policai.org' },
  });
}

function params<T>(value: T): { params: Promise<T> } {
  return { params: Promise.resolve(value) };
}

describe('assessment AI systems API routes', () => {
  beforeEach(() => {
    state.session = makeSession('contributor');
    state.limiter = null;
    state.dbRun = () => {
      throw new Error('database must not be reached');
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns 401 when unauthenticated across GET, POST, PATCH, and DELETE', async () => {
    state.session = null;

    const responses = await Promise.all([
      getSystems(
        new Request(`https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/systems`),
        params({ assessmentId: ASSESSMENT_ID }),
      ),
      postSystem(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/systems`,
          JSON.stringify({
            name: 'Litigation Drafting Copilot',
            vendor: 'LexAssist AU',
            modelOrPlatform: 'Sydney LLM',
          }),
        ),
        params({ assessmentId: ASSESSMENT_ID }),
      ),
      patchSystem(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`,
          JSON.stringify({ deploymentStatus: 'production' }),
          'PATCH',
        ),
        params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
      ),
      deleteSystem(
        deleteRequest(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`),
        params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
      ),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Sign in required.' });
    }
  });

  it('enforces RBAC: rejects viewer writes and contributor deletes with 403', async () => {
    state.session = makeSession('viewer');

    const viewerPost = await postSystem(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/systems`,
        JSON.stringify({
          name: 'Blocked System',
          vendor: 'Vendor Co',
          modelOrPlatform: 'Model X',
        }),
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(viewerPost.status).toBe(403);

    const viewerPatch = await patchSystem(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`,
        JSON.stringify({ riskTier: 'high' }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
    );
    expect(viewerPatch.status).toBe(403);

    const viewerDelete = await deleteSystem(
      deleteRequest(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`),
      params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
    );
    expect(viewerDelete.status).toBe(403);

    state.session = makeSession('contributor');
    const contributorDelete = await deleteSystem(
      deleteRequest(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`),
      params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
    );
    expect(contributorDelete.status).toBe(403);
    expect((await contributorDelete.json()).error).toMatch(/auditor/i);
  });

  it('rejects malformed JSON and invalid inputs with 400 without touching the database', async () => {
    for (const malformed of ['{"name":', '[1,2]', 'null']) {
      const postRes = await postSystem(
        jsonRequest(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems`, malformed),
        params({ assessmentId: ASSESSMENT_ID }),
      );
      expect(postRes.status).toBe(400);
      expect(await postRes.json()).toEqual({ error: 'Invalid JSON request body.' });

      const patchRes = await patchSystem(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`,
          malformed,
          'PATCH',
        ),
        params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
      );
      expect(patchRes.status).toBe(400);
      expect(await patchRes.json()).toEqual({ error: 'Invalid JSON request body.' });
    }

    const invalidCases = [
      { name: 'X', vendor: 'Vendor', modelOrPlatform: 'Model' },
      { name: 'Valid System', vendor: '', modelOrPlatform: 'Model' },
      { name: 'Valid System', vendor: 'Vendor', modelOrPlatform: 'Model', riskTier: 'severe' },
      {
        name: 'Valid System',
        vendor: 'Vendor',
        modelOrPlatform: 'Model',
        deploymentStatus: 'archived',
      },
      {
        name: 'Valid System',
        vendor: 'Vendor',
        modelOrPlatform: 'Model',
        dataClassification: 'secret',
      },
      {
        name: 'Valid System',
        vendor: 'Vendor',
        modelOrPlatform: 'Model',
        ownerEmail: 'invalid-email',
      },
      {
        name: 'Valid System',
        vendor: 'Vendor',
        modelOrPlatform: 'Model',
        usesAdmApp17: 'yes',
      },
      {
        name: 'Valid System',
        vendor: 'Vendor',
        modelOrPlatform: 'Model',
        linkedReviewIds: ['not-a-uuid'],
      },
    ];

    for (const payload of invalidCases) {
      const res = await postSystem(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/systems`,
          JSON.stringify(payload),
        ),
        params({ assessmentId: ASSESSMENT_ID }),
      );
      expect(res.status).toBe(400);
    }

    const badPatch = await patchSystem(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`,
        JSON.stringify({ riskTier: 'compliant' }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
    );
    expect(badPatch.status).toBe(400);
  });

  it('enforces RATE_LIMIT_AUDIT_API on Cloudflare Workers', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
    state.limiter = {
      async limit() {
        return { success: false };
      },
    };

    const res = await getSystems(
      new Request(
        `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/systems`,
        { headers: { 'cf-connecting-ip': '203.0.113.10' } },
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('returns 409 Conflict for POST, PATCH, and DELETE on an archived assessment', async () => {
    const writes: string[] = [];
    state.session = makeSession('owner');
    state.dbRun = (fn) =>
      fn((async (sql: string) => {
        if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) {
          writes.push(sql);
        }
        if (sql.includes('FROM ai_systems s')) {
          return {
            rows: [
              {
                id: SYSTEM_ID,
                org_id: ORG_ID,
                assessment_id: ASSESSMENT_ID,
                name: 'Archived System',
                vendor: 'Vendor Co',
                model_or_platform: 'Model X',
                deployment_status: 'production',
                risk_tier: 'high',
                owner_name: 'Owner',
                owner_email: 'owner@firm.example',
                data_classification: 'internal',
                uses_adm_app17: false,
                purpose_summary: 'Summary',
                last_reviewed_at: null,
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-01T00:00:00.000Z',
                assessment_status: 'archived',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM assessments')) {
          return { rows: [{ id: ASSESSMENT_ID, status: 'archived' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }) as unknown as DbQuery);

    const postRes = await postSystem(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/systems`,
        JSON.stringify({
          name: 'Blocked New System',
          vendor: 'Vendor Co',
          modelOrPlatform: 'Model X',
        }),
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(postRes.status).toBe(409);
    expect((await postRes.json()).error).toMatch(/archived and read-only/);

    const patchRes = await patchSystem(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`,
        JSON.stringify({ deploymentStatus: 'retired' }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
    );
    expect(patchRes.status).toBe(409);

    const deleteRes = await deleteSystem(
      deleteRequest(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`),
      params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
    );
    expect(deleteRes.status).toBe(409);
    expect(writes).toEqual([]);
  });

  it('supports happy-path GET with drift impacts, POST, PATCH, and DELETE scoped to active org', async () => {
    const seenOrgScopedCalls: boolean[] = [];

    state.dbRun = (fn) =>
      fn((async (sql: string, values: readonly unknown[] = []) => {
        if (sql.includes('org_id')) {
          seenOrgScopedCalls.push(values.includes(ORG_ID));
        }
        if (sql.includes('FROM assessments a') && sql.includes('LEFT JOIN catalog_snapshots')) {
          return {
            rows: [{ id: ASSESSMENT_ID, payload: SAMPLE_CATALOG }],
            rowCount: 1,
          };
        }
        if (sql.includes('SELECT id, status') && sql.includes('FROM assessments')) {
          return { rows: [{ id: ASSESSMENT_ID, status: 'active' }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO ai_systems')) {
          return {
            rows: [
              {
                id: SYSTEM_ID,
                org_id: values[0],
                assessment_id: values[1],
                name: values[2],
                vendor: values[3],
                model_or_platform: values[4],
                deployment_status: values[5],
                risk_tier: values[6],
                owner_name: values[7],
                owner_email: values[8],
                data_classification: values[9],
                uses_adm_app17: values[10],
                purpose_summary: values[11],
                last_reviewed_at: values[12],
                created_at: values[14],
                updated_at: values[14],
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('INSERT INTO ai_system_reviews')) {
          return { rows: [{ review_id: REVIEW_ID }], rowCount: 1 };
        }
        if (sql.includes('FROM ai_systems') && !sql.includes('JOIN assessments a')) {
          return {
            rows: [
              {
                id: SYSTEM_ID,
                org_id: ORG_ID,
                assessment_id: ASSESSMENT_ID,
                name: 'Litigation Drafting Copilot',
                vendor: 'LexAssist Enterprise AU',
                model_or_platform: 'Private Sydney LLM',
                deployment_status: 'production',
                risk_tier: 'high',
                owner_name: 'Head of Litigation',
                owner_email: 'litigation@southerncross.example',
                data_classification: 'court_restricted',
                uses_adm_app17: false,
                purpose_summary: 'Drafts litigation chronologies and summaries.',
                last_reviewed_at: '2026-12-03T00:00:00.000Z',
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-03T00:00:00.000Z',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM ai_system_obligations')) {
          return {
            rows: [
              { system_id: SYSTEM_ID, obligation_id: 'federal-court-gpn-ai-01' },
              {
                system_id: SYSTEM_ID,
                obligation_id: 'instrument:oaic-guidance-commercial-ai-products',
              },
            ],
            rowCount: 2,
          };
        }
        if (sql.includes('FROM ai_system_reviews')) {
          return {
            rows: [{ system_id: SYSTEM_ID, review_id: REVIEW_ID }],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM obligation_responses')) {
          return {
            rows: [
              {
                obligation_id: 'federal-court-gpn-ai-01',
                policy_id: 'federal-court-gpn-ai',
                readiness_status: 'drift_review_required',
              },
              {
                obligation_id: 'instrument:oaic-guidance-commercial-ai-products',
                policy_id: 'oaic-guidance-commercial-ai-products',
                readiness_status: 'evidence_recorded',
              },
            ],
            rowCount: 2,
          };
        }
        if (sql.includes('FROM drift_events')) {
          return {
            rows: [
              {
                policy_id: 'federal-court-gpn-ai',
                acknowledged_at: null,
              },
              {
                policy_id: 'oaic-guidance-commercial-ai-products',
                acknowledged_at: '2026-11-20T00:00:00.000Z',
              },
            ],
            rowCount: 2,
          };
        }
        if (sql.includes('FROM ai_systems s') && sql.includes('JOIN assessments a')) {
          return {
            rows: [
              {
                id: SYSTEM_ID,
                org_id: ORG_ID,
                assessment_id: ASSESSMENT_ID,
                name: 'Litigation Drafting Copilot',
                vendor: 'LexAssist Enterprise AU',
                model_or_platform: 'Private Sydney LLM',
                deployment_status: 'production',
                risk_tier: 'high',
                owner_name: 'Head of Litigation',
                owner_email: 'litigation@southerncross.example',
                data_classification: 'court_restricted',
                uses_adm_app17: false,
                purpose_summary: 'Drafts litigation chronologies and summaries.',
                last_reviewed_at: '2026-12-03T00:00:00.000Z',
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-03T00:00:00.000Z',
                assessment_status: 'active',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('UPDATE ai_systems')) {
          return {
            rows: [
              {
                id: SYSTEM_ID,
                org_id: ORG_ID,
                assessment_id: ASSESSMENT_ID,
                name: values[3],
                vendor: values[4],
                model_or_platform: values[5],
                deployment_status: values[6],
                risk_tier: values[7],
                owner_name: values[8],
                owner_email: values[9],
                data_classification: values[10],
                uses_adm_app17: values[11],
                purpose_summary: values[12],
                last_reviewed_at: values[13],
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: values[15],
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('DELETE FROM ai_systems')) {
          return { rows: [{ id: SYSTEM_ID }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }) as unknown as DbQuery);

    const createRes = await postSystem(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/systems`,
        JSON.stringify({
          name: 'Litigation Drafting Copilot',
          vendor: 'LexAssist Enterprise AU',
          modelOrPlatform: 'Private Sydney LLM',
          deploymentStatus: 'production',
          riskTier: 'high',
          ownerName: 'Head of Litigation',
          ownerEmail: 'litigation@southerncross.example',
          dataClassification: 'court_restricted',
          usesAdmApp17: false,
          purposeSummary: 'Drafts litigation chronologies and summaries.',
          linkedObligationIds: ['federal-court-gpn-ai-01'],
          linkedReviewIds: [REVIEW_ID],
        }),
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.system.id).toBe(SYSTEM_ID);
    expect(createdBody.system.linkedObligationIds).toEqual(['federal-court-gpn-ai-01']);
    expect(createdBody.system.linkedReviewIds).toEqual([REVIEW_ID]);

    state.session = makeSession('viewer');
    const getRes = await getSystems(
      new Request(
        `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/systems`,
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.systems).toHaveLength(1);
    expect(getBody.driftImpactsBySystemId[SYSTEM_ID]).toEqual({
      systemId: SYSTEM_ID,
      openDriftCount: 1,
      impactedPolicyIds: ['federal-court-gpn-ai'],
      impactedPolicyTitles: ['GPN-AI — Use of Generative Artificial Intelligence'],
      impactedObligationIds: ['federal-court-gpn-ai-01'],
    });
    expect(getBody.summary.total).toBe(1);
    expect(getBody.summary.inProduction).toBe(1);
    expect(getBody.summary.driftImpactedCount).toBe(1);

    state.session = makeSession('contributor');
    const patchRes = await patchSystem(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`,
        JSON.stringify({
          deploymentStatus: 'retired',
          riskTier: 'medium',
          usesAdmApp17: true,
        }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
    );
    expect(patchRes.status).toBe(200);
    const patchedBody = await patchRes.json();
    expect(patchedBody.system.deploymentStatus).toBe('retired');
    expect(patchedBody.system.riskTier).toBe('medium');
    expect(patchedBody.system.usesAdmApp17).toBe(true);

    state.session = makeSession('auditor');
    const deleteRes = await deleteSystem(
      deleteRequest(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`),
      params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
    );
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ deleted: true, systemId: SYSTEM_ID });
    expect(seenOrgScopedCalls.length).toBeGreaterThan(0);
    expect(seenOrgScopedCalls.every(Boolean)).toBe(true);
  });

  it('returns 404 for invalid assessment or system UUIDs without touching the database', async () => {
    state.session = makeSession('auditor');

    const badGet = await getSystems(
      new Request('https://audit.policai.org/api/workspaces/assessments/not-a-uuid/systems'),
      params({ assessmentId: 'not-a-uuid' }),
    );
    expect(badGet.status).toBe(404);

    const badPatch = await patchSystem(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/systems/not-a-uuid`,
        JSON.stringify({ deploymentStatus: 'retired' }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, systemId: 'not-a-uuid' }),
    );
    expect(badPatch.status).toBe(404);

    const badDelete = await deleteSystem(
      deleteRequest(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems/not-a-uuid`),
      params({ assessmentId: ASSESSMENT_ID, systemId: 'not-a-uuid' }),
    );
    expect(badDelete.status).toBe(404);
  });

  it('rejects cross-origin POST, PATCH, and DELETE requests with 403', async () => {
    state.session = makeSession('owner');
    const crossHeaders = {
      'content-type': 'application/json',
      origin: 'https://policai.org',
    };
    const responses = await Promise.all([
      postSystem(
        new Request(
          `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/systems`,
          {
            method: 'POST',
            headers: crossHeaders,
            body: JSON.stringify({
              name: 'Cross Site System',
              vendor: 'Vendor',
              modelOrPlatform: 'Model',
            }),
          },
        ),
        params({ assessmentId: ASSESSMENT_ID }),
      ),
      patchSystem(
        new Request(
          `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`,
          {
            method: 'PATCH',
            headers: crossHeaders,
            body: JSON.stringify({ deploymentStatus: 'retired' }),
          },
        ),
        params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
      ),
      deleteSystem(
        new Request(
          `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/systems/${SYSTEM_ID}`,
          { method: 'DELETE', headers: { origin: 'https://policai.org' } },
        ),
        params({ assessmentId: ASSESSMENT_ID, systemId: SYSTEM_ID }),
      ),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(403);
    }
  });
});
