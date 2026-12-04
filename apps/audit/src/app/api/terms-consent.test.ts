import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionContext } from '@/lib/auth';
import { TERMS_NOT_ACCEPTED_MESSAGE } from '@/lib/legal';

const db = vi.hoisted(() => ({ calls: 0 }));

vi.mock('@/lib/db', () => ({
  withDb: async () => {
    db.calls += 1;
    return null;
  },
  withDbTransaction: async () => {
    db.calls += 1;
    return null;
  },
}));

vi.mock('@/lib/session', () => {
  const org = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Harbour Legal',
    slug: 'harbour-legal',
    abn: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    plan: 'free',
    planStatus: 'active',
    billingInterval: null,
    seatLimit: 1,
    role: 'owner',
  } as SessionContext['activeOrg'];
  return {
    getCurrentSession: async () => ({
      sessionId: 'session-1',
      user: { id: 'user-1', email: 'owner@harbour.example', displayName: null },
      activeOrg: org,
      role: 'owner',
      orgs: [org],
    }),
  };
});

const packCheckout = await import('./checkout/pack/route');
const requestLink = await import('./auth/request-link/route');
const billingCheckout = await import('./billing/checkout/route');

function json(path: string, body: unknown) {
  return new Request(`https://audit.policai.org${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://audit.policai.org',
    },
    body: JSON.stringify(body),
  });
}

function form(path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return new Request(`https://audit.policai.org${path}`, {
    method: 'POST',
    headers: { origin: 'https://audit.policai.org' },
    body,
  });
}

describe('click-wrap terms acceptance', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    db.calls = 0;
    process.env.STRIPE_SECRET_KEY = 'sk_test';
    fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ id: 'cs_1', url: 'https://checkout.stripe.com/c/cs_1' }), {
            status: 200,
          }),
      );
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it.each([
    ['pack checkout (JSON)', () => packCheckout.POST(json('/api/checkout/pack', { email: 'gc@firm.com.au', packKind: 'court_pack' }))],
    ['pack checkout (form)', () => packCheckout.POST(form('/api/checkout/pack', { email: 'gc@firm.com.au', packKind: 'court_pack' }))],
    ['sign-in link (JSON)', () => requestLink.POST(json('/api/auth/request-link', { email: 'gc@firm.com.au' }))],
    ['sign-in link (form)', () => requestLink.POST(form('/api/auth/request-link', { email: 'gc@firm.com.au', acceptTerms: 'no' }))],
    ['workspace upgrade (JSON)', () => billingCheckout.POST(json('/api/billing/checkout', { plan: 'team', interval: 'month' }))],
    ['workspace upgrade (form)', () => billingCheckout.POST(form('/api/billing/checkout', { plan: 'team', interval: 'month' }))],
  ])('%s is refused without acceptance and starts nothing', async (_name, call) => {
    const response = await call();
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: TERMS_NOT_ACCEPTED_MESSAGE });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(db.calls).toBe(0);
  });

  it('creates the Checkout session once the box is ticked, with Stripe consent required', async () => {
    const pack = await packCheckout.POST(
      form('/api/checkout/pack', { email: 'gc@firm.com.au', packKind: 'court_pack', acceptTerms: 'yes' }),
    );
    expect(pack.status).toBe(303);
    const upgrade = await billingCheckout.POST(
      json('/api/billing/checkout', { plan: 'team', interval: 'month', acceptTerms: true }),
    );
    expect(upgrade.status).toBe(200);
    for (const call of fetchSpy.mock.calls) {
      const body = new URLSearchParams(String((call[1] as RequestInit).body));
      expect(body.get('consent_collection[terms_of_service]')).toBe('required');
    }
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
