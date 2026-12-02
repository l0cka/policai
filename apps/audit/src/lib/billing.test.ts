import { describe, expect, it, vi } from 'vitest';
import {
  applySubscriptionWebhookEvent,
  createBillingPortalSession,
  createPackCreditPromoCode,
  createSubscriptionCheckoutSession,
} from './billing';
import type { DbQuery } from './db';
import { createOrgInvitation } from './team';

describe('Stripe subscriptions, pack credit hook, and team invites', () => {
  it('builds AUD GST-inclusive subscription checkout sessions with promotion codes enabled', async () => {
    let capturedBody = '';
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({ id: 'cs_sub_1', url: 'https://checkout.stripe.com/c/sub_1' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const session = await createSubscriptionCheckoutSession({
      secretKey: 'sk_test_123',
      orgId: 'org-1',
      orgName: 'Harbour Legal',
      customerEmail: 'owner@harbour.com.au',
      plan: 'team',
      interval: 'month',
      successUrl: 'https://audit.policai.org/workspaces?subscribed=1',
      cancelUrl: 'https://audit.policai.org/workspaces?canceled=1',
      fetchImpl,
    });

    expect(session.id).toBe('cs_sub_1');
    const form = new URLSearchParams(capturedBody);
    expect(form.get('mode')).toBe('subscription');
    expect(form.get('allow_promotion_codes')).toBe('true');
    expect(form.get('line_items[0][price_data][currency]')).toBe('aud');
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe('44900');
    expect(form.get('metadata[org_id]')).toBe('org-1');
    expect(form.get('metadata[plan]')).toBe('team');
  });

  it('creates billing portal sessions and 30-day pack credit promo codes', async () => {
    const portalFetch = vi.fn(async () =>
      new Response(JSON.stringify({ url: 'https://billing.stripe.com/session/123' }), {
        status: 200,
      }),
    ) as unknown as typeof fetch;

    const portal = await createBillingPortalSession({
      secretKey: 'sk_test_123',
      stripeCustomerId: 'cus_123',
      returnUrl: 'https://audit.policai.org/workspaces',
      fetchImpl: portalFetch,
    });
    expect(portal.url).toBe('https://billing.stripe.com/session/123');

    const promoFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'cpn_123' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'PACKCREDIT495' }), { status: 200 }),
      ) as unknown as typeof fetch;

    const code = await createPackCreditPromoCode({
      secretKey: 'sk_test_123',
      packKind: 'organisation_pack',
      checkoutSessionId: 'cs_pack_1',
      fetchImpl: promoFetch,
    });
    expect(code).toBe('PACKCREDIT495');
  });

  it('updates organisation plan and seat limit on subscription lifecycle webhooks', async () => {
    const recordedValues: unknown[][] = [];
    const query: DbQuery = vi.fn(async (_sql: string, values) => {
      recordedValues.push([...(values ?? [])]);
      return { rows: [{ id: 'org-1' }], rowCount: 1 } as never;
    });

    const activated = await applySubscriptionWebhookEvent(query, {
      type: 'checkout.session.completed',
      data: {
        object: {
          mode: 'subscription',
          customer: 'cus_team_1',
          subscription: 'sub_team_1',
          metadata: { org_id: 'org-1', plan: 'team', billing_interval: 'month' },
        },
      },
    });
    expect(activated).toEqual({ applied: true, orgId: 'org-1' });
    expect(recordedValues[0]).toEqual(['org-1', 'team', 10, 'month', 'cus_team_1', 'sub_team_1']);

    const deleted = await applySubscriptionWebhookEvent(query, {
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: 'sub_team_1',
          customer: 'cus_team_1',
          status: 'canceled',
          metadata: { org_id: 'org-1', plan: 'team' },
        },
      },
    });
    expect(deleted).toEqual({ applied: true, orgId: 'org-1' });
    expect(recordedValues[1]?.slice(0, 3)).toEqual(['free', 'canceled', 1]);
  });

  it('enforces workspace seat limits when inviting colleagues', async () => {
    const fullQuery: DbQuery = vi.fn(async (sql: string) => {
      if (sql.includes('FROM memberships m')) {
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('AS count')) {
        return { rows: [{ count: '1' }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    });

    await expect(
      createOrgInvitation(fullQuery, {
        orgId: 'org-1',
        invitedBy: 'user-1',
        email: 'colleague@firm.com.au',
        role: 'auditor',
        seatLimit: 1,
      }),
    ).rejects.toThrow(/Seat limit \(1\) reached/i);
  });
});
