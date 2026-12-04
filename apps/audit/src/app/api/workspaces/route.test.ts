import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionContext } from '@/lib/auth';
import type { DbQuery } from '@/lib/db';

const state = vi.hoisted(() => ({
  role: 'owner' as SessionContext['role'],
  stripeSubscriptionId: null as string | null,
  signedIn: true,
  statements: [] as string[],
}));

vi.mock('@/lib/db', () => {
  const query = (async (sql: string) => {
    state.statements.push(sql.replace(/\s+/g, ' ').trim());
    return { rows: [], rowCount: 1 };
  }) as unknown as DbQuery;
  return {
    withDb: (fn: (q: DbQuery) => unknown) => fn(query),
    withDbTransaction: (fn: (q: DbQuery) => unknown) => fn(query),
  };
});

vi.mock('@/lib/session', () => ({
  getCurrentSession: async () => {
    if (!state.signedIn) return null;
    const org = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Harbour Legal',
      slug: 'harbour-legal',
      abn: null,
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: state.stripeSubscriptionId,
      plan: 'team',
      planStatus: 'active',
      billingInterval: 'month',
      seatLimit: 10,
      role: state.role,
    } as SessionContext['activeOrg'];
    return {
      sessionId: 'session-1',
      user: { id: 'user-1', email: 'owner@harbour.example', displayName: null },
      activeOrg: org,
      role: state.role,
      orgs: [org],
    } satisfies SessionContext;
  },
}));

const { DELETE } = await import('./route');

function request(body: unknown) {
  return new Request('https://audit.policai.org/api/workspaces', {
    method: 'DELETE',
    headers: {
      'content-type': 'application/json',
      origin: 'https://audit.policai.org',
    },
    body: JSON.stringify(body),
  });
}

describe('DELETE /api/workspaces', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    state.role = 'owner';
    state.stripeSubscriptionId = null;
    state.signedIn = true;
    state.statements.length = 0;
    process.env.STRIPE_SECRET_KEY = 'sk_test';
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('refuses anyone who is signed out or below owner, and deletes nothing', async () => {
    state.signedIn = false;
    expect((await DELETE(request({ confirmName: 'Harbour Legal' }))).status).toBe(401);
    state.signedIn = true;
    state.role = 'auditor';
    expect((await DELETE(request({ confirmName: 'Harbour Legal' }))).status).toBe(403);
    expect(state.statements).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('requires the exact workspace name before cancelling or deleting anything', async () => {
    state.stripeSubscriptionId = 'sub_1';
    const response = await DELETE(request({ confirmName: 'harbour' }));
    expect(response.status).toBe(400);
    expect(state.statements).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('cancels the Stripe subscription, signs members out and deletes the organisation', async () => {
    state.stripeSubscriptionId = 'sub_1';
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({ id: 'sub_1' }), { status: 200 }));

    const response = await DELETE(request({ confirmName: 'Harbour Legal' }));
    expect(await response.json()).toEqual({ deleted: true });
    expect(String(fetchSpy.mock.calls[0][0])).toBe('https://api.stripe.com/v1/subscriptions/sub_1');
    expect((fetchSpy.mock.calls[0][1] as RequestInit).method).toBe('DELETE');
    expect(state.statements).toEqual([
      'DELETE FROM sessions WHERE user_id IN (SELECT user_id FROM memberships WHERE org_id = $1)',
      'DELETE FROM organisations WHERE id = $1',
    ]);
  });

  it('keeps the workspace when Stripe refuses the cancellation', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.stripeSubscriptionId = 'sub_1';
    fetchSpy.mockResolvedValue(new Response('boom', { status: 500 }));

    const response = await DELETE(request({ confirmName: 'Harbour Legal' }));
    expect(response.status).toBe(500);
    expect(state.statements).toHaveLength(0);
    logged.mockRestore();
  });

  it('deletes a workspace with no subscription without calling Stripe', async () => {
    const response = await DELETE(request({ confirmName: 'Harbour Legal' }));
    expect(await response.json()).toEqual({ deleted: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects cross-origin DELETE requests with 403', async () => {
    const response = await DELETE(
      new Request('https://audit.policai.org/api/workspaces', {
        method: 'DELETE',
        headers: {
          'content-type': 'application/json',
          origin: 'https://policai.org',
        },
        body: JSON.stringify({ confirmName: 'Harbour Legal' }),
      }),
    );
    expect(response.status).toBe(403);
    expect(state.statements).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
