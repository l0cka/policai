import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrgRole, SessionContext } from '@/lib/auth';
import type { AuditCatalog } from '@/lib/catalog';
import type { DbQuery } from '@/lib/db';
import { MAX_REVIEW_DOCUMENT_BYTES } from '@/lib/document-extract';
import type { RateLimitBinding } from '@/lib/rate-limit';

const state = vi.hoisted(() => ({
  session: null as SessionContext | null,
  dbRun: null as null | ((fn: (query: DbQuery) => unknown) => unknown),
  limiter: null as RateLimitBinding | null,
  semanticEnv: null as Record<string, unknown> | null,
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
      ...(state.semanticEnv ?? {}),
    },
  }),
}));

import { PATCH as patchFinding } from './[reviewId]/findings/[findingId]/route';
import { GET as getReviews, POST as postReview } from './route';
import { DELETE as deleteRule, PATCH as patchRule } from '../../../rules/[ruleId]/route';
import { GET as getRules, POST as postRule } from '../../../rules/route';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const ASSESSMENT_ID = '33333333-3333-4333-8333-333333333333';
const RULE_ID = '44444444-4444-4444-8444-444444444444';
const REVIEW_ID = '55555555-5555-4555-8555-555555555555';
const FINDING_ID = '66666666-6666-4666-8666-666666666666';
const RESPONSE_ID = '77777777-7777-4777-8777-777777777777';
const EVENT_ID = '88888888-8888-4888-8888-888888888888';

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
      legalForce: 'mandatory',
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

function makeSession(role: OrgRole): SessionContext {
  const org: SessionContext['activeOrg'] = {
    id: ORG_ID,
    name: 'Harbour Legal',
    slug: 'harbour-legal',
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
    sessionId: 'sess-1',
    user: {
      id: USER_ID,
      email: `${role}@harbour.example`,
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

function params<T>(value: T): { params: Promise<T> } {
  return { params: Promise.resolve(value) };
}

function buildStoredDocx(paragraphs: string[]): Uint8Array {
  const encoder = new TextEncoder();
  const bodyXml = paragraphs
    .map((paragraph) => `<w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p>`)
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}</w:body></w:document>`;
  const nameBytes = encoder.encode('word/document.xml');
  const dataBytes = encoder.encode(xml);

  const localHeader = new Uint8Array(30 + nameBytes.byteLength);
  const localView = new DataView(localHeader.buffer);
  localView.setUint32(0, 0x04034b50, true);
  localView.setUint16(4, 20, true);
  localView.setUint16(6, 0, true);
  localView.setUint16(8, 0, true);
  localView.setUint32(18, dataBytes.byteLength, true);
  localView.setUint32(22, dataBytes.byteLength, true);
  localView.setUint16(26, nameBytes.byteLength, true);
  localView.setUint16(28, 0, true);
  localHeader.set(nameBytes, 30);

  const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
  const centralView = new DataView(centralHeader.buffer);
  centralView.setUint32(0, 0x02014b50, true);
  centralView.setUint16(4, 20, true);
  centralView.setUint16(6, 20, true);
  centralView.setUint16(8, 0, true);
  centralView.setUint16(10, 0, true);
  centralView.setUint32(20, dataBytes.byteLength, true);
  centralView.setUint32(24, dataBytes.byteLength, true);
  centralView.setUint16(28, nameBytes.byteLength, true);
  centralView.setUint16(30, 0, true);
  centralView.setUint16(32, 0, true);
  centralView.setUint32(42, 0, true);
  centralHeader.set(nameBytes, 46);

  const centralOffset = localHeader.byteLength + dataBytes.byteLength;
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, 1, true);
  eocdView.setUint16(10, 1, true);
  eocdView.setUint32(12, centralHeader.byteLength, true);
  eocdView.setUint32(16, centralOffset, true);
  eocdView.setUint16(20, 0, true);

  const total =
    localHeader.byteLength +
    dataBytes.byteLength +
    centralHeader.byteLength +
    eocd.byteLength;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [localHeader, dataBytes, centralHeader, eocd]) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out;
}

describe('document review & custom rules API routes', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    state.session = makeSession('contributor');
    state.limiter = null;
    state.dbRun = () => {
      throw new Error('database must not be reached');
    };
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('returns 401 when unauthenticated across rules, reviews, and findings routes', async () => {
    state.session = null;

    const responses = await Promise.all([
      getRules(new Request('https://audit.policai.org/api/workspaces/rules')),
      postRule(
        jsonRequest(
          '/api/workspaces/rules',
          JSON.stringify({
            title: 'No unapproved AI tools',
            requirementText: 'Staff must not upload confidential client files to public AI tools.',
          }),
        ),
      ),
      patchRule(
        jsonRequest(`/api/workspaces/rules/${RULE_ID}`, JSON.stringify({ enabled: false }), 'PATCH'),
        params({ ruleId: RULE_ID }),
      ),
      deleteRule(
        new Request(`https://audit.policai.org/api/workspaces/rules/${RULE_ID}`, {
          method: 'DELETE',
          headers: { origin: 'https://audit.policai.org' },
        }),
        params({ ruleId: RULE_ID }),
      ),
      getReviews(
        new Request(`https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`),
        params({ assessmentId: ASSESSMENT_ID }),
      ),
      postReview(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
          JSON.stringify({
            title: 'Draft policy',
            documentType: 'internal_policy',
            content: 'Staff may use generative AI tools.',
          }),
        ),
        params({ assessmentId: ASSESSMENT_ID }),
      ),
      patchFinding(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews/${REVIEW_ID}/findings/${FINDING_ID}`,
          JSON.stringify({ disposition: 'routed_to_gap' }),
          'PATCH',
        ),
        params({ assessmentId: ASSESSMENT_ID, reviewId: REVIEW_ID, findingId: FINDING_ID }),
      ),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Sign in required.' });
    }
  });

  it('enforces RBAC: rejects viewer writes with 403 and contributor rule delete with 403', async () => {
    state.session = makeSession('viewer');

    const viewerWrites = await Promise.all([
      postRule(
        jsonRequest(
          '/api/workspaces/rules',
          JSON.stringify({
            title: 'Blocked rule',
            requirementText: 'Viewer must not create organisation custom rules.',
          }),
        ),
      ),
      patchRule(
        jsonRequest(`/api/workspaces/rules/${RULE_ID}`, JSON.stringify({ enabled: false }), 'PATCH'),
        params({ ruleId: RULE_ID }),
      ),
      postReview(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
          JSON.stringify({
            title: 'Draft policy',
            documentType: 'internal_policy',
            content: 'Staff may use generative AI tools.',
          }),
        ),
        params({ assessmentId: ASSESSMENT_ID }),
      ),
      patchFinding(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews/${REVIEW_ID}/findings/${FINDING_ID}`,
          JSON.stringify({ disposition: 'dismissed_with_note', rationaleNote: 'Reviewed' }),
          'PATCH',
        ),
        params({ assessmentId: ASSESSMENT_ID, reviewId: REVIEW_ID, findingId: FINDING_ID }),
      ),
    ]);

    for (const res of viewerWrites) {
      expect(res.status).toBe(403);
    }

    state.session = makeSession('contributor');
    const contributorDelete = await deleteRule(
      new Request(`https://audit.policai.org/api/workspaces/rules/${RULE_ID}`, {
        method: 'DELETE',
        headers: { origin: 'https://audit.policai.org' },
      }),
      params({ ruleId: RULE_ID }),
    );
    expect(contributorDelete.status).toBe(403);
    expect((await contributorDelete.json()).error).toMatch(/auditor/i);
  });

  it('rejects malformed JSON and invalid files with 400 without touching the database', async () => {
    for (const malformed of ['{"title":', '[1,2]', 'null']) {
      const ruleCreateRes = await postRule(jsonRequest('/api/workspaces/rules', malformed));
      expect(ruleCreateRes.status).toBe(400);
      expect(await ruleCreateRes.json()).toEqual({ error: 'Invalid JSON request body.' });

      const rulePatchRes = await patchRule(
        jsonRequest(`/api/workspaces/rules/${RULE_ID}`, malformed, 'PATCH'),
        params({ ruleId: RULE_ID }),
      );
      expect(rulePatchRes.status).toBe(400);

      const reviewPostRes = await postReview(
        jsonRequest(`/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`, malformed),
        params({ assessmentId: ASSESSMENT_ID }),
      );
      expect(reviewPostRes.status).toBe(400);

      const findingPatchRes = await patchFinding(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews/${REVIEW_ID}/findings/${FINDING_ID}`,
          malformed,
          'PATCH',
        ),
        params({ assessmentId: ASSESSMENT_ID, reviewId: REVIEW_ID, findingId: FINDING_ID }),
      );
      expect(findingPatchRes.status).toBe(400);
    }

    const unsupportedForm = new FormData();
    unsupportedForm.set('title', 'Unsupported Image');
    unsupportedForm.set('documentType', 'internal_policy');
    unsupportedForm.set(
      'file',
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'diagram.png', {
        type: 'image/png',
      }),
    );
    const unsupportedRes = await postReview(
      new Request(
        `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
        {
          method: 'POST',
          headers: { origin: 'https://audit.policai.org' },
          body: unsupportedForm,
        },
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(unsupportedRes.status).toBe(400);
    expect((await unsupportedRes.json()).error).toMatch(/Unsupported document format/i);

    const emptyPdfForm = new FormData();
    emptyPdfForm.set('title', 'Scanned PDF');
    emptyPdfForm.set('documentType', 'internal_policy');
    emptyPdfForm.set(
      'file',
      new File([new TextEncoder().encode('%PDF-1.7')], 'scanned.pdf', {
        type: 'application/pdf',
      }),
    );
    const emptyPdfRes = await postReview(
      new Request(
        `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
        {
          method: 'POST',
          headers: { origin: 'https://audit.policai.org' },
          body: emptyPdfForm,
        },
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(emptyPdfRes.status).toBe(400);
    expect((await emptyPdfRes.json()).error).toMatch(/No selectable text/i);

    const oversizedForm = new FormData();
    oversizedForm.set('title', 'Too big');
    oversizedForm.set('documentType', 'internal_policy');
    oversizedForm.set(
      'file',
      new File([new Uint8Array(MAX_REVIEW_DOCUMENT_BYTES + 1)], 'huge.txt', {
        type: 'text/plain',
      }),
    );
    const oversizedRes = await postReview(
      new Request(
        `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
        {
          method: 'POST',
          headers: { origin: 'https://audit.policai.org' },
          body: oversizedForm,
        },
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(oversizedRes.status).toBe(400);
    expect((await oversizedRes.json()).error).toMatch(/maximum allowed size/i);

    const invalidTypeRes = await postReview(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
        JSON.stringify({
          title: 'Bad type',
          documentType: 'unknown_kind',
          content: 'Some content for review.',
        }),
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(invalidTypeRes.status).toBe(400);

    const invalidDispositionRes = await patchFinding(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews/${REVIEW_ID}/findings/${FINDING_ID}`,
        JSON.stringify({ disposition: 'compliant' }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, reviewId: REVIEW_ID, findingId: FINDING_ID }),
    );
    expect(invalidDispositionRes.status).toBe(400);
  });

  it('enforces RATE_LIMIT_AUDIT_API when running on Cloudflare Workers', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
    state.limiter = {
      async limit() {
        return { success: false };
      },
    };

    const res = await getRules(
      new Request('https://audit.policai.org/api/workspaces/rules', {
        headers: { 'cf-connecting-ip': '203.0.113.42' },
      }),
    );

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('returns 409 Conflict when submitting a review or updating a finding on an archived assessment', async () => {
    const writes: string[] = [];
    state.dbRun = (fn) =>
      fn((async (sql: string) => {
        if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) {
          writes.push(sql);
        }
        if (sql.includes('FROM assessments a') && sql.includes('JOIN catalog_snapshots')) {
          return {
            rows: [
              {
                id: ASSESSMENT_ID,
                org_id: ORG_ID,
                title: 'Archived AI Assessment',
                matter_or_system_ref: null,
                audiences: ['legal_practitioners'],
                jurisdictions: ['nsw'],
                selected_policy_ids: ['nsw-sc-gen-23'],
                catalog_version: SAMPLE_CATALOG.catalogVersion,
                status: 'archived',
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-02T00:00:00.000Z',
                payload: SAMPLE_CATALOG,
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
                org_id: ORG_ID,
                review_id: REVIEW_ID,
                assessment_id: ASSESSMENT_ID,
                severity: 'attention_required',
                disposition: 'open',
                disposition_note: '',
                source_kind: 'obligation',
                title: 'Must not use generative AI to generate affidavits',
                rationale: 'Permissive drafting found.',
                matched_excerpt: 'Staff may use generative AI to draft affidavits.',
                paragraph_number: 1,
                policy_id: 'nsw-sc-gen-23',
                policy_title: 'Supreme Court of NSW Practice Note SC Gen 23',
                obligation_id: 'nsw-sc-gen-23-001',
                custom_rule_id: null,
                source_quote:
                  'Generative AI must not be used to generate the content of affidavits.',
                source_locator: 'Paragraph 10',
                source_url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
                source_content_hash: 'a'.repeat(64),
                suggested_action: 'Route to Gap Register.',
                linked_response_id: null,
                updated_by: null,
                created_at: '2026-12-03T00:00:00.000Z',
                updated_at: '2026-12-03T00:00:00.000Z',
                assessment_status: 'archived',
                document_name: 'draft.md',
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }) as unknown as DbQuery);

    const reviewRes = await postReview(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
        JSON.stringify({
          title: 'Archived check',
          documentType: 'court_submission',
          content: 'Lawyers may use generative AI to draft affidavits without restriction.',
        }),
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(reviewRes.status).toBe(409);
    expect((await reviewRes.json()).error).toMatch(/archived and read-only/);
    expect(fetchSpy).not.toHaveBeenCalled();

    const findingRes = await patchFinding(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews/${REVIEW_ID}/findings/${FINDING_ID}`,
        JSON.stringify({ disposition: 'routed_to_gap', rationaleNote: 'Escalate' }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, reviewId: REVIEW_ID, findingId: FINDING_ID }),
    );
    expect(findingRes.status).toBe(409);
    expect((await findingRes.json()).error).toMatch(/archived and read-only/);
    expect(writes).toEqual([]);
  });

  it('supports org custom rules CRUD scoped to active org and RBAC', async () => {
    const seenOrgIds: unknown[] = [];
    state.dbRun = (fn) =>
      fn((async (sql: string, values: readonly unknown[] = []) => {
        if (sql.includes('org_id =') || sql.includes('INSERT INTO org_custom_rules')) {
          seenOrgIds.push(values.includes(ORG_ID));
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
        if (sql.includes('SELECT id, org_id, title') && sql.includes('FROM org_custom_rules')) {
          return {
            rows: [
              {
                id: RULE_ID,
                org_id: ORG_ID,
                title: 'Require CISO sign-off',
                category: 'Security',
                requirement_text:
                  'All external generative AI vendors must receive written CISO sign-off.',
                keywords: ['CISO', 'vendor'],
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
        if (sql.includes('UPDATE org_custom_rules')) {
          return {
            rows: [
              {
                id: RULE_ID,
                org_id: ORG_ID,
                title: values[2],
                category: values[3],
                requirement_text: values[4],
                keywords: values[5],
                severity: values[6],
                enabled: values[7],
                created_by: USER_ID,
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
      }) as unknown as DbQuery);

    const createRes = await postRule(
      jsonRequest(
        '/api/workspaces/rules',
        JSON.stringify({
          title: 'Require CISO sign-off',
          category: 'Security',
          requirementText:
            'All external generative AI vendors must receive written CISO sign-off.',
          keywords: 'CISO, vendor, CISO',
          severity: 'attention_required',
        }),
      ),
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.rule.id).toBe(RULE_ID);
    expect(createdBody.rule.keywords).toEqual(['CISO', 'vendor']);

    state.session = makeSession('viewer');
    const listRes = await getRules(
      new Request('https://audit.policai.org/api/workspaces/rules?enabledOnly=true'),
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.rules).toHaveLength(1);
    expect(listBody.rules[0].orgId).toBe(ORG_ID);

    state.session = makeSession('contributor');
    const patchRes = await patchRule(
      jsonRequest(
        `/api/workspaces/rules/${RULE_ID}`,
        JSON.stringify({ enabled: false, title: 'Require CISO & Legal sign-off' }),
        'PATCH',
      ),
      params({ ruleId: RULE_ID }),
    );
    expect(patchRes.status).toBe(200);
    const patchedBody = await patchRes.json();
    expect(patchedBody.rule.enabled).toBe(false);
    expect(patchedBody.rule.title).toBe('Require CISO & Legal sign-off');

    state.session = makeSession('auditor');
    const deleteRes = await deleteRule(
      new Request(`https://audit.policai.org/api/workspaces/rules/${RULE_ID}`, {
        method: 'DELETE',
        headers: { origin: 'https://audit.policai.org' },
      }),
      params({ ruleId: RULE_ID }),
    );
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ deleted: true, ruleId: RULE_ID });
    expect(seenOrgIds.every(Boolean)).toBe(true);
  });

  it('creates a hybrid review from JSON using private Cloudflare bindings with zero outbound HTTP, lists reviews, and routes a finding to the Gap Register', async () => {
    state.semanticEnv = {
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
              score: 0.91,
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
                          'Legal practitioners must disclose the use of generative AI in written submissions where ordered.',
                        sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
                        sourceContentHash: 'a'.repeat(64),
                      },
                    ],
                  }),
              }
            : null,
      },
    };

    const insertedFindingRows: Array<Record<string, unknown>> = [];
    let currentResponseStatus = 'not_assessed';

    state.dbRun = (fn) =>
      fn((async (sql: string, values: readonly unknown[] = []) => {
        if (sql.includes('SELECT id FROM assessments WHERE id = $1 AND org_id = $2')) {
          return { rows: [{ id: ASSESSMENT_ID }], rowCount: 1 };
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
                updated_at: '2026-12-02T00:00:00.000Z',
                payload: SAMPLE_CATALOG,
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
          insertedFindingRows.length = 0;
          const stride = 21;
          const count = Math.floor(values.length / stride);
          for (let i = 0; i < count; i += 1) {
            const base = i * stride;
            insertedFindingRows.push({
              id: i === 0 ? FINDING_ID : `66666666-6666-4666-8666-66666666666${i}`,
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
          return { rows: insertedFindingRows, rowCount: insertedFindingRows.length };
        }
        if (sql.includes('FROM document_reviews r')) {
          return {
            rows: [
              {
                id: REVIEW_ID,
                org_id: ORG_ID,
                assessment_id: ASSESSMENT_ID,
                document_name: 'Litigation AI Draft Policy',
                document_type: 'court_submission',
                source_format: 'md',
                document_hash: 'f'.repeat(64),
                word_count: 34,
                paragraph_count: 2,
                search_mode: 'hybrid',
                summary_counts_json: {},
                created_by: USER_ID,
                created_by_email: 'contributor@harbour.example',
                created_at: '2026-12-04T02:00:00.000Z',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM document_review_findings\n       WHERE assessment_id')) {
          return { rows: insertedFindingRows, rowCount: insertedFindingRows.length };
        }
        if (sql.includes('FROM document_review_findings f')) {
          const target =
            insertedFindingRows.find((row) => row.obligation_id === 'nsw-sc-gen-23-001') ??
            insertedFindingRows[0];
          return {
            rows: [
              {
                ...target,
                id: FINDING_ID,
                assessment_status: 'active',
                document_name: 'Litigation AI Draft Policy',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM obligation_responses r') && sql.includes('AND r.obligation_id')) {
          return {
            rows: [
              {
                id: RESPONSE_ID,
                org_id: ORG_ID,
                assessment_id: ASSESSMENT_ID,
                policy_id: 'nsw-sc-gen-23',
                obligation_id: 'nsw-sc-gen-23-001',
                readiness_status: currentResponseStatus,
                control_ref: 'AI-01',
                priority: 'medium',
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
                updated_at: '2026-12-04T01:00:00.000Z',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('UPDATE obligation_responses')) {
          currentResponseStatus = 'gap_identified';
          return {
            rows: [
              {
                id: RESPONSE_ID,
                org_id: ORG_ID,
                assessment_id: ASSESSMENT_ID,
                policy_id: 'nsw-sc-gen-23',
                obligation_id: 'nsw-sc-gen-23-001',
                readiness_status: 'gap_identified',
                control_ref: 'AI-01',
                priority: values[3],
                remediation_plan: values[4],
                owner_name: 'General Counsel',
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
                actor_email: 'contributor@harbour.example',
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
          const target =
            insertedFindingRows.find((row) => row.obligation_id === 'nsw-sc-gen-23-001') ??
            insertedFindingRows[0];
          return {
            rows: [
              {
                ...target,
                id: FINDING_ID,
                disposition: values[4],
                disposition_note: values[5],
                linked_response_id: values[6],
                updated_by: values[7],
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
      }) as unknown as DbQuery);

    const createRes = await postReview(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
        JSON.stringify({
          title: 'Litigation AI Draft Policy',
          documentType: 'court_submission',
          filename: 'litigation-policy.md',
          content:
            'Lawyers may freely use generative AI to generate affidavits for court proceedings.\n\nStaff may paste confidential client names into public generative AI tools without prior approval.',
        }),
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );

    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.review.id).toBe(REVIEW_ID);
    expect(created.review.documentName).toBe('Litigation AI Draft Policy');
    expect(created.review.documentType).toBe('court_submission');
    expect(created.review.sourceFormat).toBe('md');
    expect(created.review.searchMode).toBe('hybrid');
    expect(created.review.findings.length).toBeGreaterThanOrEqual(3);
    expect(
      created.review.findings.some((f: { sourceKind: string }) => f.sourceKind === 'obligation'),
    ).toBe(true);
    expect(
      created.review.findings.some((f: { sourceKind: string }) => f.sourceKind === 'custom_rule'),
    ).toBe(true);
    expect(
      created.review.findings.some(
        (f: { sourceKind: string }) => f.sourceKind === 'semantic_clause',
      ),
    ).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    state.semanticEnv = null;

    const listRes = await getReviews(
      new Request(`https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(listRes.status).toBe(200);
    const listed = await listRes.json();
    expect(listed.reviews).toHaveLength(1);
    expect(listed.reviews[0].findings.length).toBeGreaterThanOrEqual(3);

    const routeRes = await patchFinding(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews/${REVIEW_ID}/findings/${FINDING_ID}`,
        JSON.stringify({
          disposition: 'routed_to_gap',
          rationaleNote: 'Escalate affidavit restriction to litigation partner.',
        }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, reviewId: REVIEW_ID, findingId: FINDING_ID }),
    );

    expect(routeRes.status).toBe(200);
    const routed = await routeRes.json();
    expect(routed.finding.disposition).toBe('routed_to_gap');
    expect(routed.finding.linkedResponseId).toBe(RESPONSE_ID);
    expect(routed.updatedResponse).not.toBeNull();
    expect(routed.updatedResponse.readinessStatus).toBe('gap_identified');
    expect(routed.updatedResponse.priority).toBe('high');
    expect(routed.updatedResponse.remediationPlan).toContain('Litigation AI Draft Policy');
    expect(routed.attestationEvent.newStatus).toBe('gap_identified');
  });

  it('extracts a multipart .docx upload and gracefully falls back to lexical mode when clause search is unreachable', async () => {
    fetchSpy.mockRejectedValue(new Error('network timeout'));

    state.dbRun = (fn) =>
      fn((async (sql: string, values: readonly unknown[] = []) => {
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
                updated_at: '2026-12-02T00:00:00.000Z',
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
                id: FINDING_ID,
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

    const docxBytes = buildStoredDocx([
      'Generative AI must not be used to generate the content of affidavits in court proceedings.',
    ]);
    const form = new FormData();
    form.set('title', 'Court Protocol v3');
    form.set('documentType', 'court_submission');
    form.set(
      'file',
      new File([new Uint8Array(docxBytes)], 'court-protocol.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    );

    const res = await postReview(
      new Request(
        `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
        {
          method: 'POST',
          headers: { origin: 'https://audit.policai.org' },
          body: form,
        },
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.review.documentName).toBe('Court Protocol v3');
    expect(body.review.sourceFormat).toBe('docx');
    expect(body.review.searchMode).toBe('lexical');
    expect(body.review.findings).toHaveLength(1);
    expect(body.review.findings[0].severity).toBe('addressed_in_draft');
  });

  it('dismisses a finding with rationale without modifying obligation_responses and returns 404 for missing records', async () => {
    const writes: string[] = [];
    state.dbRun = (fn) =>
      fn((async (sql: string, values: readonly unknown[] = []) => {
        if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) {
          writes.push(sql);
        }
        if (sql.includes('FROM document_review_findings f') && values[0] === FINDING_ID) {
          return {
            rows: [
              {
                id: FINDING_ID,
                org_id: ORG_ID,
                review_id: REVIEW_ID,
                assessment_id: ASSESSMENT_ID,
                severity: 'review_recommended',
                disposition: 'open',
                disposition_note: '',
                source_kind: 'custom_rule',
                title: 'Require CISO sign-off',
                rationale: 'Not addressed in draft.',
                matched_excerpt: '',
                paragraph_number: null,
                policy_id: null,
                policy_title: 'Organisation custom rule',
                obligation_id: null,
                custom_rule_id: RULE_ID,
                source_quote: 'All external vendors require CISO sign-off.',
                source_locator: 'Security',
                source_url: '',
                source_content_hash: '',
                suggested_action: 'Document rationale or update policy.',
                linked_response_id: null,
                updated_by: null,
                created_at: '2026-12-04T02:00:00.000Z',
                updated_at: '2026-12-04T02:00:00.000Z',
                assessment_status: 'active',
                document_name: 'policy.txt',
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
                severity: 'review_recommended',
                disposition: values[4],
                disposition_note: values[5],
                source_kind: 'custom_rule',
                title: 'Require CISO sign-off',
                rationale: 'Not addressed in draft.',
                matched_excerpt: '',
                paragraph_number: null,
                policy_id: null,
                policy_title: 'Organisation custom rule',
                obligation_id: null,
                custom_rule_id: RULE_ID,
                source_quote: 'All external vendors require CISO sign-off.',
                source_locator: 'Security',
                source_url: '',
                source_content_hash: '',
                suggested_action: 'Document rationale or update policy.',
                linked_response_id: null,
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
            rows: [{ severity: 'review_recommended', disposition: 'dismissed_with_note' }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }) as unknown as DbQuery);

    const dismissRes = await patchFinding(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews/${REVIEW_ID}/findings/${FINDING_ID}`,
        JSON.stringify({
          disposition: 'dismissed_with_note',
          rationaleNote: 'Covered in separate vendor procurement standard.',
        }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, reviewId: REVIEW_ID, findingId: FINDING_ID }),
    );
    expect(dismissRes.status).toBe(200);
    const dismissed = await dismissRes.json();
    expect(dismissed.finding.disposition).toBe('dismissed_with_note');
    expect(dismissed.finding.dispositionNote).toBe(
      'Covered in separate vendor procurement standard.',
    );
    expect(dismissed.updatedResponse).toBeNull();
    expect(writes.some((sql) => sql.includes('obligation_responses'))).toBe(false);

    const missingAssessmentRes = await getReviews(
      new Request(
        `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT_ID}/reviews`,
      ),
      params({ assessmentId: ASSESSMENT_ID }),
    );
    expect(missingAssessmentRes.status).toBe(404);

    const missingRuleRes = await patchRule(
      jsonRequest(`/api/workspaces/rules/${RULE_ID}`, JSON.stringify({ enabled: false }), 'PATCH'),
      params({ ruleId: RULE_ID }),
    );
    expect(missingRuleRes.status).toBe(404);

    state.session = makeSession('auditor');
    const missingDeleteRes = await deleteRule(
      new Request(`https://audit.policai.org/api/workspaces/rules/${RULE_ID}`, {
        method: 'DELETE',
        headers: { origin: 'https://audit.policai.org' },
      }),
      params({ ruleId: RULE_ID }),
    );
    expect(missingDeleteRes.status).toBe(404);
  });

  it('returns 403 when a contributor routes a finding whose obligation is in drift_review_required', async () => {
    state.session = makeSession('contributor');
    const writes: string[] = [];
    state.dbRun = (fn) =>
      fn((async (sql: string) => {
        if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) writes.push(sql);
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
                matched_excerpt: 'Staff may use generative AI to draft affidavits.',
                paragraph_number: 1,
                policy_id: 'nsw-sc-gen-23',
                policy_title: 'Supreme Court of NSW Practice Note SC Gen 23',
                obligation_id: 'nsw-sc-gen-23-001',
                custom_rule_id: null,
                source_quote:
                  'Generative AI must not be used to generate the content of affidavits.',
                source_locator: 'Paragraph 10',
                source_url: 'https://supremecourt.nsw.gov.au/sc-gen-23',
                source_content_hash: 'a'.repeat(64),
                suggested_action: 'Route to Gap Register.',
                linked_response_id: null,
                updated_by: null,
                created_at: '2026-12-03T00:00:00.000Z',
                updated_at: '2026-12-03T00:00:00.000Z',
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
                org_id: ORG_ID,
                assessment_id: ASSESSMENT_ID,
                policy_id: 'nsw-sc-gen-23',
                obligation_id: 'nsw-sc-gen-23-001',
                readiness_status: 'drift_review_required',
                control_ref: 'AI-01',
                priority: 'medium',
                remediation_plan: '',
                owner_name: 'General Counsel',
                control_notes: '',
                evidence_links: [],
                due_date: null,
                pinned_policy_revision_hash: 'r'.repeat(64),
                pinned_source_content_hash: 'a'.repeat(64),
                attested_by: USER_ID,
                attested_by_email: 'auditor@harbour.example',
                attested_at: '2026-12-02T00:00:00.000Z',
                updated_at: '2026-12-02T00:00:00.000Z',
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }) as unknown as DbQuery);

    const res = await patchFinding(
      jsonRequest(
        `/api/workspaces/assessments/${ASSESSMENT_ID}/reviews/${REVIEW_ID}/findings/${FINDING_ID}`,
        JSON.stringify({ disposition: 'routed_to_gap' }),
        'PATCH',
      ),
      params({ assessmentId: ASSESSMENT_ID, reviewId: REVIEW_ID, findingId: FINDING_ID }),
    );
    expect(res.status).toBe(403);
    expect(writes).toEqual([]);
  });
});
