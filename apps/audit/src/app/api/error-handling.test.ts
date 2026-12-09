import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionContext } from '@/lib/auth';
import type { DbQuery } from '@/lib/db';
import type { RateLimitBinding } from '@/lib/rate-limit';

const db = vi.hoisted(() => ({
  run: null as null | ((fn: (query: DbQuery) => unknown) => unknown),
  checkoutLimiter: null as RateLimitBinding | null,
}));

vi.mock('@/lib/db', () => ({
  withDb: (fn: (query: DbQuery) => unknown) => db.run!(fn),
  withDbTransaction: (fn: (query: DbQuery) => unknown) => db.run!(fn),
}));

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: {
      RATE_LIMIT_CHECKOUT: db.checkoutLimiter ?? undefined,
    },
  }),
}));

vi.mock('@/lib/session', () => {
  const org = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Harbour Legal',
    slug: 'harbour-legal',
    abn: null,
    stripeCustomerId: 'cus_test_1',
    stripeSubscriptionId: null,
    plan: 'team',
    planStatus: 'active',
    billingInterval: 'month',
    seatLimit: 10,
    role: 'owner',
  };
  const session: SessionContext = {
    sessionId: 'session-1',
    user: { id: '66666666-6666-4666-8666-666666666666', email: 'owner@harbour.example', displayName: null },
    activeOrg: org as SessionContext['activeOrg'],
    role: 'owner',
    orgs: [org as SessionContext['activeOrg']],
  };
  return { getCurrentSession: async () => session };
});

const ASSESSMENT = '22222222-2222-4222-8222-222222222222';
const RESPONSE = '33333333-3333-4333-8333-333333333333';
const DRIFT = '44444444-4444-4444-8444-444444444444';
const RULE = '55555555-5555-4555-8555-555555555555';
const REVIEW = '77777777-7777-4777-8777-777777777777';
const FINDING = '88888888-8888-4888-8888-888888888888';
const SYSTEM = '99999999-9999-4999-8999-999999999999';

function jsonRequest(
  path: string,
  body: string,
  method = 'POST',
  extraHeaders: Record<string, string> = {},
) {
  return new Request(`https://audit.policai.org${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: 'https://audit.policai.org',
      ...extraHeaders,
    },
    body,
  });
}

function params<T>(value: T) {
  return { params: Promise.resolve(value) };
}

type Call = (body: string) => Promise<Response>;

async function jsonRoutes(): Promise<Record<string, Call>> {
  const requestLink = await import('./auth/request-link/route');
  const packCheckout = await import('./checkout/pack/route');
  const billingCheckout = await import('./billing/checkout/route');
  const workspaces = await import('./workspaces/route');
  const team = await import('./workspaces/team/route');
  const alerts = await import('./workspaces/alerts/route');
  const assessments = await import('./workspaces/assessments/route');
  const assessment = await import('./workspaces/assessments/[assessmentId]/route');
  const response = await import('./workspaces/assessments/[assessmentId]/responses/[responseId]/route');
  const bulk = await import('./workspaces/assessments/[assessmentId]/responses/bulk/route');
  const acknowledge = await import(
    './workspaces/assessments/[assessmentId]/drift/[driftEventId]/acknowledge/route'
  );
  const rules = await import('./workspaces/rules/route');
  const rule = await import('./workspaces/rules/[ruleId]/route');
  const reviews = await import('./workspaces/assessments/[assessmentId]/reviews/route');
  const finding = await import(
    './workspaces/assessments/[assessmentId]/reviews/[reviewId]/findings/[findingId]/route'
  );
  const systems = await import('./workspaces/assessments/[assessmentId]/systems/route');
  const system = await import('./workspaces/assessments/[assessmentId]/systems/[systemId]/route');
  const apiKeys = await import('./workspaces/api-keys/route');
  return {
    'auth/request-link': (b) => requestLink.POST(jsonRequest('/api/auth/request-link', b)),
    'checkout/pack': (b) => packCheckout.POST(jsonRequest('/api/checkout/pack', b)),
    'billing/checkout': (b) => billingCheckout.POST(jsonRequest('/api/billing/checkout', b)),
    'workspaces DELETE': (b) => workspaces.DELETE(jsonRequest('/api/workspaces', b, 'DELETE')),
    'workspaces/team': (b) => team.POST(jsonRequest('/api/workspaces/team', b)),
    'workspaces/alerts': (b) => alerts.POST(jsonRequest('/api/workspaces/alerts', b)),
    'workspaces/assessments': (b) => assessments.POST(jsonRequest('/api/workspaces/assessments', b)),
    'assessments/[id] PATCH': (b) =>
      assessment.PATCH(jsonRequest(`/api/workspaces/assessments/${ASSESSMENT}`, b, 'PATCH'), params({ assessmentId: ASSESSMENT })),
    'responses/[id] PATCH': (b) =>
      response.PATCH(
        jsonRequest(`/api/workspaces/assessments/${ASSESSMENT}/responses/${RESPONSE}`, b, 'PATCH'),
        params({ assessmentId: ASSESSMENT, responseId: RESPONSE }),
      ),
    'responses/bulk': (b) =>
      bulk.POST(jsonRequest(`/api/workspaces/assessments/${ASSESSMENT}/responses/bulk`, b), params({ assessmentId: ASSESSMENT })),
    'drift acknowledge': (b) =>
      acknowledge.POST(
        jsonRequest(`/api/workspaces/assessments/${ASSESSMENT}/drift/${DRIFT}/acknowledge`, b),
        params({ assessmentId: ASSESSMENT, driftEventId: DRIFT }),
      ),
    'workspaces/rules POST': (b) => rules.POST(jsonRequest('/api/workspaces/rules', b)),
    'workspaces/rules/[id] PATCH': (b) =>
      rule.PATCH(jsonRequest(`/api/workspaces/rules/${RULE}`, b, 'PATCH'), params({ ruleId: RULE })),
    'assessments/[id]/reviews POST': (b) =>
      reviews.POST(
        jsonRequest(`/api/workspaces/assessments/${ASSESSMENT}/reviews`, b),
        params({ assessmentId: ASSESSMENT }),
      ),
    'findings/[id] PATCH': (b) =>
      finding.PATCH(
        jsonRequest(
          `/api/workspaces/assessments/${ASSESSMENT}/reviews/${REVIEW}/findings/${FINDING}`,
          b,
          'PATCH',
        ),
        params({ assessmentId: ASSESSMENT, reviewId: REVIEW, findingId: FINDING }),
      ),
    'assessments/[id]/systems POST': (b) =>
      systems.POST(
        jsonRequest(`/api/workspaces/assessments/${ASSESSMENT}/systems`, b),
        params({ assessmentId: ASSESSMENT }),
      ),
    'systems/[id] PATCH': (b) =>
      system.PATCH(
        jsonRequest(`/api/workspaces/assessments/${ASSESSMENT}/systems/${SYSTEM}`, b, 'PATCH'),
        params({ assessmentId: ASSESSMENT, systemId: SYSTEM }),
      ),
    'workspaces/api-keys POST': (b) => apiKeys.POST(jsonRequest('/api/workspaces/api-keys', b)),
  };
}

describe('API error handling', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_example';
    process.env.AUDIT_APP_ORIGIN = 'https://audit.policai.org';
    db.checkoutLimiter = null;
    db.run = () => {
      throw new Error('database must not be reached');
    };
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleError.mockRestore();
    vi.unstubAllGlobals();
  });

  it('answers malformed JSON with 400 on every JSON route without touching the database', async () => {
    const routes = await jsonRoutes();
    expect(Object.keys(routes)).toHaveLength(18);
    for (const [name, call] of Object.entries(routes)) {
      for (const malformed of ['{"email": ', '[1,2]', 'null']) {
        const res = await call(malformed);
        expect(res.status, `${name} ${malformed}`).toBe(400);
        expect(await res.json(), name).toEqual({ error: 'Invalid JSON request body.' });
      }
    }
  });

  it('hides unexpected database errors behind a generic 500', async () => {
    const leak = 'duplicate key value violates unique constraint "org_invitations_pkey" on host 10.0.0.5';
    db.run = async () => {
      throw new Error(leak);
    };
    const routes = await jsonRoutes();
    const res = await routes['workspaces/team'](JSON.stringify({ email: 'new@harbour.example', role: 'viewer' }));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('duplicate key');
    expect(text).not.toContain('10.0.0.5');
    expect(JSON.parse(text)).toEqual({ error: 'Something went wrong on our side. Please try again.' });
    expect(consoleError).toHaveBeenCalled();
  });

  it('keeps intentional validation and conflict messages with 400 and 409', async () => {
    const routes = await jsonRoutes();
    const invalidWebhook = await routes['workspaces/alerts'](
      JSON.stringify({ driftWebhookUrl: 'https://localhost/hook' }),
    );
    expect(invalidWebhook.status).toBe(400);
    expect(await invalidWebhook.json()).toEqual({
      error: 'Drift webhook URL must target a public HTTPS endpoint.',
    });

    db.run = (fn) =>
      fn((async (sql: string) => {
        if (sql.includes('FROM assessments')) return { rows: [{ status: 'archived' }], rowCount: 1 };
        throw new Error(`unexpected write: ${sql}`);
      }) as unknown as DbQuery);
    const archived = await routes['responses/bulk'](
      JSON.stringify({ responseIds: [RESPONSE], patch: { priority: 'high' } }),
    );
    expect(archived.status).toBe(409);
    expect((await archived.json()).error).toMatch(/archived and read-only/);
  });

  it('rejects cross-origin and sibling-site mutations on cookie-authenticated routes with 403', async () => {
    const logout = await import('./auth/logout/route');
    const billingCheckout = await import('./billing/checkout/route');
    const billingPortal = await import('./billing/portal/route');
    const workspaces = await import('./workspaces/route');
    const team = await import('./workspaces/team/route');
    const alerts = await import('./workspaces/alerts/route');
    const assessments = await import('./workspaces/assessments/route');
    const systems = await import('./workspaces/assessments/[assessmentId]/systems/route');
    const system = await import('./workspaces/assessments/[assessmentId]/systems/[systemId]/route');

    const badHeadersList: Record<string, string>[] = [
      { 'content-type': 'application/json', origin: 'https://policai.org' },
      { 'content-type': 'application/json', origin: 'https://evil.example' },
      {
        'content-type': 'application/json',
        origin: 'https://audit.policai.org',
        'sec-fetch-site': 'same-site',
      },
      { 'content-type': 'application/json' },
    ];

    for (const headers of badHeadersList) {
      const calls = [
        logout.POST(new Request('https://audit.policai.org/api/auth/logout', { method: 'POST', headers })),
        billingCheckout.POST(
          new Request('https://audit.policai.org/api/billing/checkout', {
            method: 'POST',
            headers,
            body: JSON.stringify({ plan: 'team', interval: 'month' }),
          }),
        ),
        billingPortal.POST(
          new Request('https://audit.policai.org/api/billing/portal', { method: 'POST', headers }),
        ),
        workspaces.DELETE(
          new Request('https://audit.policai.org/api/workspaces', {
            method: 'DELETE',
            headers,
            body: JSON.stringify({ confirmName: 'Harbour Legal' }),
          }),
        ),
        team.POST(
          new Request('https://audit.policai.org/api/workspaces/team', {
            method: 'POST',
            headers,
            body: JSON.stringify({ email: 'a@b.example', role: 'viewer' }),
          }),
        ),
        alerts.POST(
          new Request('https://audit.policai.org/api/workspaces/alerts', {
            method: 'POST',
            headers,
            body: JSON.stringify({}),
          }),
        ),
        assessments.POST(
          new Request('https://audit.policai.org/api/workspaces/assessments', {
            method: 'POST',
            headers,
            body: JSON.stringify({ title: 'Test Assessment' }),
          }),
        ),
        systems.POST(
          new Request(
            `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT}/systems`,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({ name: 'Test AI', vendor: 'V', modelOrPlatform: 'M' }),
            },
          ),
          params({ assessmentId: ASSESSMENT }),
        ),
        system.PATCH(
          new Request(
            `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT}/systems/${SYSTEM}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ deploymentStatus: 'retired' }),
            },
          ),
          params({ assessmentId: ASSESSMENT, systemId: SYSTEM }),
        ),
        system.DELETE(
          new Request(
            `https://audit.policai.org/api/workspaces/assessments/${ASSESSMENT}/systems/${SYSTEM}`,
            {
              method: 'DELETE',
              headers,
            },
          ),
          params({ assessmentId: ASSESSMENT, systemId: SYSTEM }),
        ),
      ];
      for (const res of await Promise.all(calls)) {
        expect(res.status).toBe(403);
      }
    }
  });

  it('enforces RATE_LIMIT_CHECKOUT on pack checkout, billing checkout, and billing portal', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
    db.checkoutLimiter = {
      async limit() {
        return { success: false };
      },
    };

    const packCheckout = await import('./checkout/pack/route');
    const billingCheckout = await import('./billing/checkout/route');
    const billingPortal = await import('./billing/portal/route');

    const responses = await Promise.all([
      packCheckout.POST(
        jsonRequest('/api/checkout/pack', JSON.stringify({ email: 'buyer@firm.com.au' }), 'POST', {
          'cf-connecting-ip': '203.0.113.10',
        }),
      ),
      billingCheckout.POST(
        jsonRequest(
          '/api/billing/checkout',
          JSON.stringify({ plan: 'team', interval: 'month' }),
          'POST',
          { 'cf-connecting-ip': '203.0.113.10' },
        ),
      ),
      billingPortal.POST(
        new Request('https://audit.policai.org/api/billing/portal', {
          method: 'POST',
          headers: {
            origin: 'https://audit.policai.org',
            'cf-connecting-ip': '203.0.113.10',
          },
        }),
      ),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBe('60');
    }
  });
});
