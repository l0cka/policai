import { describe, expect, it, vi } from 'vitest';
import {
  applySubscriptionWebhookEvent,
  createBillingPortalSession,
  createPackCreditPromoCode,
  createSubscriptionCheckoutSession,
  effectiveSeatLimit,
  effectiveSubscriptionPlan,
  formatPackCreditExpiry,
  hasPaidEntitlement,
  rollOverUnusedPackCredit,
  voidPackCreditForRefundedCharge,
} from './billing';
import type { DbQuery } from './db';
import { createOrgInvitation } from './team';

describe('Stripe subscriptions, pack credit hook, and team invites', () => {
  it('builds AUD subscription checkout sessions with no tax calculation and promotion codes enabled', async () => {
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
    expect(form.has('automatic_tax[enabled]')).toBe(false);
    expect(form.has('line_items[0][price_data][tax_behavior]')).toBe(false);
    expect(form.get('consent_collection[terms_of_service]')).toBe('required');
    expect(form.get('custom_text[terms_of_service_acceptance][message]')).toContain(
      '(https://audit.policai.org/disclaimer)',
    );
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

    const credit = await createPackCreditPromoCode({
      secretKey: 'sk_test_123',
      packKind: 'organisation_pack',
      checkoutSessionId: 'cs_pack_1',
      nowMs: Date.parse('2026-12-04T03:00:00Z'),
      fetchImpl: promoFetch,
    });
    expect(credit).toEqual({ code: 'PACKCREDIT495', expiresAt: '2027-01-03T03:00:00.000Z' });
    expect(formatPackCreditExpiry(credit.expiresAt)).toBe('3 January 2027');
    expect(formatPackCreditExpiry('2027-01-03T14:30:00.000Z')).toBe('4 January 2027');
  });

  function stripeStub(routes: Record<string, unknown>) {
    const calls: Array<{ method: string; path: string; body: URLSearchParams; idempotencyKey: string | null }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url).replace('https://api.stripe.com/v1/', '');
      const method = init?.method ?? 'GET';
      calls.push({
        method,
        path,
        body: new URLSearchParams(String(init?.body ?? '')),
        idempotencyKey:
          (init?.headers as Record<string, string> | undefined)?.['Idempotency-Key'] ?? null,
      });
      const key = `${method} ${path}`;
      if (!(key in routes)) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify(routes[key]), { status: 200 });
    }) as unknown as typeof fetch;
    return { calls, fetchImpl };
  }

  const webhookSession = { id: 'cs_sub_9', mode: 'subscription', customer: 'cus_9' };
  const SESSION_PATH = 'GET checkout/sessions/cs_sub_9?expand[]=total_details.breakdown';
  const typedInCode = {
    discounts: [],
    total_details: {
      amount_discount: 14900,
      breakdown: { discounts: [{ amount: 14900, discount: { promotion_code: 'promo_1' } }] },
    },
  };

  it('carries the unused $346 of a $495 pack credit to the customer balance when it exceeds a $149 first invoice', async () => {
    const { calls, fetchImpl } = stripeStub({
      [SESSION_PATH]: typedInCode,
      'GET promotion_codes/promo_1': { metadata: { checkout_session_id: 'cs_pack_1' } },
      'GET customers/cus_9/balance_transactions?limit=100': { data: [] },
      'POST customers/cus_9/balance_transactions': { id: 'cbtxn_1' },
    });

    const result = await rollOverUnusedPackCredit({
      secretKey: 'sk_test_123',
      session: webhookSession,
      lookupPackKind: async (id) => (id === 'cs_pack_1' ? 'organisation_pack' : null),
      fetchImpl,
    });

    expect(result).toEqual({ creditedCentsAud: 34600 });
    const credit = calls.find((call) => call.method === 'POST');
    expect(credit?.body.get('amount')).toBe('-34600');
    expect(credit?.body.get('currency')).toBe('aud');
    expect(credit?.body.get('metadata[pack_checkout_session_id]')).toBe('cs_pack_1');
    expect(credit?.idempotencyKey).toBe('pack-credit-rollover:cs_pack_1');
  });

  it('credits nothing when the pack credit was fully used, was already carried over, or no pack code was applied', async () => {
    const fullyUsed = stripeStub({
      [SESSION_PATH]: {
        discounts: [{ promotion_code: { id: 'promo_1' } }],
        total_details: { amount_discount: 24900 },
      },
      'GET promotion_codes/promo_1': { metadata: { checkout_session_id: 'cs_pack_1' } },
    });
    expect(
      await rollOverUnusedPackCredit({
        secretKey: 'sk_test_123',
        session: webhookSession,
        lookupPackKind: async () => 'court_pack',
        fetchImpl: fullyUsed.fetchImpl,
      }),
    ).toEqual({ creditedCentsAud: 0 });

    const replay = stripeStub({
      [SESSION_PATH]: typedInCode,
      'GET promotion_codes/promo_1': { metadata: { checkout_session_id: 'cs_pack_1' } },
      'GET customers/cus_9/balance_transactions?limit=100': {
        data: [{ metadata: { pack_checkout_session_id: 'cs_pack_1' } }],
      },
    });
    expect(
      await rollOverUnusedPackCredit({
        secretKey: 'sk_test_123',
        session: webhookSession,
        lookupPackKind: async () => 'organisation_pack',
        fetchImpl: replay.fetchImpl,
      }),
    ).toEqual({ creditedCentsAud: 0 });
    expect(replay.calls.some((call) => call.method === 'POST')).toBe(false);

    const otherPromo = stripeStub({
      [SESSION_PATH]: typedInCode,
      'GET promotion_codes/promo_1': { metadata: {} },
    });
    expect(
      await rollOverUnusedPackCredit({
        secretKey: 'sk_test_123',
        session: webhookSession,
        lookupPackKind: async () => null,
        fetchImpl: otherPromo.fetchImpl,
      }),
    ).toEqual({ creditedCentsAud: 0 });

    const noDiscount = stripeStub({
      [SESSION_PATH]: { discounts: [], total_details: { amount_discount: 0 } },
    });
    expect(
      await rollOverUnusedPackCredit({
        secretKey: 'sk_test_123',
        session: webhookSession,
        lookupPackKind: async () => null,
        fetchImpl: noDiscount.fetchImpl,
      }),
    ).toEqual({ creditedCentsAud: 0 });
    expect(noDiscount.calls).toHaveLength(1);
  });

  it('fails the rollover, so the webhook is retried, when Stripe rejects the balance credit', async () => {
    const { fetchImpl } = stripeStub({
      [SESSION_PATH]: typedInCode,
      'GET promotion_codes/promo_1': { metadata: { checkout_session_id: 'cs_pack_1' } },
      'GET customers/cus_9/balance_transactions?limit=100': { data: [] },
    });
    await expect(
      rollOverUnusedPackCredit({
        secretKey: 'sk_test_123',
        session: webhookSession,
        lookupPackKind: async () => 'organisation_pack',
        fetchImpl,
      }),
    ).rejects.toThrow(/balance_transactions error \(404\)/);
  });

  it('deactivates the pack credit code when the pack payment is fully refunded and leaves it for partial refunds', async () => {
    const routes = {
      'GET checkout/sessions?payment_intent=pi_1&limit=1': {
        data: [{ id: 'cs_pack_1', mode: 'payment' }],
      },
      'GET promotion_codes?code=PACKCREDIT495&limit=1': { data: [{ id: 'promo_1' }] },
      'POST promotion_codes/promo_1': { id: 'promo_1', active: false },
    };
    const full = stripeStub(routes);
    expect(
      await voidPackCreditForRefundedCharge({
        secretKey: 'sk_test_123',
        charge: { id: 'ch_1', refunded: true, payment_intent: 'pi_1' },
        lookupCreditPromoCode: async (id) => (id === 'cs_pack_1' ? 'PACKCREDIT495' : null),
        fetchImpl: full.fetchImpl,
      }),
    ).toEqual({ voided: true });
    expect(full.calls.at(-1)?.path).toBe('promotion_codes/promo_1');
    expect(full.calls.at(-1)?.body.get('active')).toBe('false');

    const partial = stripeStub(routes);
    expect(
      await voidPackCreditForRefundedCharge({
        secretKey: 'sk_test_123',
        charge: { id: 'ch_1', refunded: false, amount_refunded: 5000, payment_intent: 'pi_1' },
        lookupCreditPromoCode: async () => 'PACKCREDIT495',
        fetchImpl: partial.fetchImpl,
      }),
    ).toEqual({ voided: false });
    expect(partial.calls).toHaveLength(0);

    const subscriptionCharge = stripeStub({
      'GET checkout/sessions?payment_intent=pi_1&limit=1': { data: [] },
    });
    expect(
      await voidPackCreditForRefundedCharge({
        secretKey: 'sk_test_123',
        charge: { id: 'ch_2', refunded: true, payment_intent: 'pi_1' },
        lookupCreditPromoCode: async () => null,
        fetchImpl: subscriptionCharge.fetchImpl,
      }),
    ).toEqual({ voided: false });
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
          payment_status: 'paid',
          customer: 'cus_team_1',
          subscription: 'sub_team_1',
          metadata: { org_id: 'org-1', plan: 'team', billing_interval: 'month' },
        },
      },
    });
    expect(activated).toEqual({ applied: true, orgId: 'org-1' });
    expect(recordedValues[0]).toEqual(['org-1', 'team', 10, 'month', 'cus_team_1', 'sub_team_1']);

    const promoActivated = await applySubscriptionWebhookEvent(query, {
      type: 'checkout.session.completed',
      data: {
        object: {
          mode: 'subscription',
          payment_status: 'no_payment_required',
          customer: 'cus_promo_1',
          subscription: 'sub_promo_1',
          metadata: { org_id: 'org-1', plan: 'practitioner', billing_interval: 'month' },
        },
      },
    });
    expect(promoActivated).toEqual({ applied: true, orgId: 'org-1' });
    expect(recordedValues[1]).toEqual([
      'org-1',
      'practitioner',
      1,
      'month',
      'cus_promo_1',
      'sub_promo_1',
    ]);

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
    expect(recordedValues[2]?.slice(0, 3)).toEqual(['free', 'canceled', 1]);
  });

  it('ignores unpaid checkout.session.completed and downgrades non-entitled subscription statuses to free', async () => {
    const recordedValues: unknown[][] = [];
    const query: DbQuery = vi.fn(async (_sql: string, values) => {
      recordedValues.push([...(values ?? [])]);
      return { rows: [{ id: 'org-1' }], rowCount: 1 } as never;
    });

    const unpaidCheckout = await applySubscriptionWebhookEvent(query, {
      type: 'checkout.session.completed',
      data: {
        object: {
          mode: 'subscription',
          payment_status: 'unpaid',
          customer: 'cus_team_1',
          subscription: 'sub_team_1',
          metadata: { org_id: 'org-1', plan: 'team', billing_interval: 'month' },
        },
      },
    });
    expect(unpaidCheckout).toEqual({ applied: false, orgId: null });
    expect(recordedValues).toHaveLength(0);

    for (const status of ['incomplete', 'incomplete_expired', 'unpaid', 'past_due', 'paused']) {
      recordedValues.length = 0;
      const res = await applySubscriptionWebhookEvent(query, {
        type: 'customer.subscription.updated',
        data: {
          object: {
            id: 'sub_team_1',
            customer: 'cus_team_1',
            status,
            metadata: { org_id: 'org-1', plan: 'team', billing_interval: 'month' },
          },
        },
      });
      expect(res).toEqual({ applied: true, orgId: 'org-1' });
      expect(recordedValues[0]?.slice(0, 4)).toEqual(['free', status, 1, null]);
    }

    for (const status of ['active', 'trialing']) {
      recordedValues.length = 0;
      const res = await applySubscriptionWebhookEvent(query, {
        type: 'customer.subscription.created',
        data: {
          object: {
            id: 'sub_team_1',
            customer: 'cus_team_1',
            status,
            metadata: { org_id: 'org-1', plan: 'team', billing_interval: 'year' },
          },
        },
      });
      expect(res).toEqual({ applied: true, orgId: 'org-1' });
      expect(recordedValues[0]?.slice(0, 4)).toEqual(['team', status, 10, 'year']);
    }

    expect(hasPaidEntitlement({ plan: 'team', planStatus: 'active' })).toBe(true);
    expect(hasPaidEntitlement({ plan: 'team', planStatus: 'trialing' })).toBe(true);
    expect(hasPaidEntitlement({ plan: 'team', planStatus: 'past_due' })).toBe(false);
    expect(hasPaidEntitlement({ plan: 'team', planStatus: 'incomplete' })).toBe(false);
    expect(effectiveSubscriptionPlan({ plan: 'team', planStatus: 'unpaid' })).toBe('free');
    expect(effectiveSeatLimit({ plan: 'team', planStatus: 'past_due', seatLimit: 10 })).toBe(1);
    expect(effectiveSeatLimit({ plan: 'team', planStatus: 'active', seatLimit: 10 })).toBe(10);
  });

  it('enforces workspace seat limits when inviting colleagues, including non-entitled plan statuses', async () => {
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

    await expect(
      createOrgInvitation(fullQuery, {
        orgId: 'org-1',
        invitedBy: 'user-1',
        email: 'colleague@firm.com.au',
        role: 'auditor',
        seatLimit: 10,
        plan: 'team',
        planStatus: 'past_due',
      }),
    ).rejects.toThrow(/Seat limit \(1\) reached/i);
  });
});
