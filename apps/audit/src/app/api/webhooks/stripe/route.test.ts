import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbQuery } from '@/lib/db';

const state = vi.hoisted(() => ({
  processedEventIds: new Set<string>(),
  packs: new Map<string, { creditPromoCode: string | null }>(),
  sent: [] as { to: string; textBody: string }[],
  minted: [] as string[],
  mintError: null as Error | null,
  rolledOver: [] as string[],
  voided: [] as string[],
  subscriptionEvents: [] as string[],
}));

const fakeQuery = (async (sql: string, params: unknown[] = []) => {
  if (sql.includes('FROM stripe_webhook_events')) {
    return { rows: state.processedEventIds.has(String(params[0])) ? [{ event_id: params[0] }] : [], rowCount: 0 };
  }
  if (sql.includes('INSERT INTO stripe_webhook_events')) {
    const id = String(params[0]);
    if (state.processedEventIds.has(id)) return { rows: [], rowCount: 0 };
    state.processedEventIds.add(id);
    return { rows: [{ event_id: id }], rowCount: 1 };
  }
  if (sql.includes('UPDATE paid_audit_packs')) {
    const pack = state.packs.get(String(params[0]));
    if (!pack || pack.creditPromoCode !== null) return { rows: [], rowCount: 0 };
    pack.creditPromoCode = String(params[1]);
    return { rows: [{ credit_promo_code: pack.creditPromoCode }], rowCount: 1 };
  }
  if (sql.includes('FROM paid_audit_packs')) {
    const pack = state.packs.get(String(params[0]));
    return { rows: pack ? [{ credit_promo_code: pack.creditPromoCode }] : [], rowCount: 0 };
  }
  throw new Error(`unexpected SQL: ${sql}`);
}) as unknown as DbQuery;

vi.mock('@/lib/db', () => ({
  withDb: (fn: (q: DbQuery) => unknown) => fn(fakeQuery),
  withDbTransaction: (fn: (q: DbQuery) => unknown) => fn(fakeQuery),
}));
vi.mock('@/lib/catalog', () => ({
  fetchAuditCatalog: async () => ({ catalogVersion: 'c'.repeat(64), policies: [], obligations: [] }),
}));
vi.mock('@/lib/stripe', () => ({
  verifyStripeWebhookSignature: () => true,
  resolvePackTokenSecret: () => 'pack-token-secret',
}));
vi.mock('@/lib/billing', () => ({
  applySubscriptionWebhookEvent: async (_query: unknown, event: { type: string }) => {
    state.subscriptionEvents.push(event.type);
  },
  createPackCreditPromoCode: async ({ checkoutSessionId }: { checkoutSessionId: string }) => {
    if (state.mintError) throw state.mintError;
    const code = `CREDIT-${state.minted.length + 1}`;
    state.minted.push(checkoutSessionId);
    return { code, expiresAt: '2027-01-03T03:00:00.000Z' };
  },
  formatPackCreditExpiry: () => '3 January 2027',
  rollOverUnusedPackCredit: async ({ session }: { session: { id: string } }) => {
    state.rolledOver.push(session.id);
    return { creditedCentsAud: 34600 };
  },
  voidPackCreditForRefundedCharge: async ({ charge }: { charge: { id: string } }) => {
    state.voided.push(charge.id);
    return { voided: true };
  },
}));
vi.mock('@/lib/email', () => ({
  createPostmarkTransportFromEnv: () => ({
    send: async (message: { to: string; textBody: string }) => {
      state.sent.push(message);
      return { provider: 'postmark', messageId: 'm' };
    },
  }),
}));
vi.mock('@/lib/pack-fulfillment', () => ({
  parseSessionScope: () => ({ packKind: 'court_pack', audiences: [], jurisdictions: [], policyIds: [] }),
  fulfillPaidCheckoutSession: async ({ session }: { session: { sessionId: string } }) => {
    const created = !state.packs.has(session.sessionId);
    if (created) state.packs.set(session.sessionId, { creditPromoCode: null });
    return { created, token: 'download-token-abcdefghijklmnop', packKind: 'court_pack', purchaserEmail: 'gc@firm.com.au' };
  },
}));

const { POST } = await import('./route');

function deliverObject(eventId: string, type: string, object: Record<string, unknown>) {
  return POST(
    new Request('https://audit.policai.org/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=x' },
      body: JSON.stringify({ id: eventId, type, data: { object } }),
    }),
  );
}

function deliver(eventId: string, type: string, paymentStatus: string) {
  return deliverObject(eventId, type, {
    id: 'cs_test_1',
    mode: 'payment',
    payment_status: paymentStatus,
    customer_details: { email: 'gc@firm.com.au' },
    metadata: {},
  });
}

describe('Stripe webhook pack fulfilment', () => {
  beforeEach(() => {
    state.processedEventIds.clear();
    state.packs.clear();
    state.sent.length = 0;
    state.minted.length = 0;
    state.mintError = null;
    state.rolledOver.length = 0;
    state.voided.length = 0;
    state.subscriptionEvents.length = 0;
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    process.env.STRIPE_SECRET_KEY = 'sk_test';
  });

  it('sends one receipt with the stored credit code and mints no second code when another event fulfils the same session', async () => {
    const first = await deliver('evt_1', 'checkout.session.completed', 'paid');
    expect(await first.json()).toEqual({ received: true, duplicate: false });
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0].textBody).toContain('CREDIT-1');

    const replay = await deliver('evt_1', 'checkout.session.completed', 'paid');
    expect(await replay.json()).toEqual({ received: true, duplicate: true });

    const second = await deliver('evt_2', 'checkout.session.async_payment_succeeded', 'paid');
    expect(await second.json()).toEqual({ received: true, duplicate: false });

    expect(state.minted).toEqual(['cs_test_1']);
    expect(state.sent).toHaveLength(1);
    expect(state.packs.get('cs_test_1')?.creditPromoCode).toBe('CREDIT-1');
  });

  it('still sends one receipt with a credit code when the success page fulfilled the pack before the webhook arrived', async () => {
    state.packs.set('cs_test_1', { creditPromoCode: null });

    const first = await deliver('evt_1', 'checkout.session.completed', 'paid');
    expect(await first.json()).toEqual({ received: true, duplicate: false });
    await deliver('evt_2', 'checkout.session.async_payment_succeeded', 'paid');

    expect(state.minted).toEqual(['cs_test_1']);
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0].textBody).toContain('CREDIT-1');
  });

  it('states the credit as an entitlement with its exact expiry date in the receipt', async () => {
    await deliver('evt_1', 'checkout.session.completed', 'paid');
    expect(state.sent[0].textBody).toContain(
      'Included 30-day credit entitlement: Your purchase includes a 100% upgrade credit code (CREDIT-1, valid until 3 January 2027) if you choose to apply it toward a Policai Audit workspace subscription.',
    );
  });

  it('answers 500 without recording the event when the credit code cannot be minted, then succeeds on retry', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.mintError = new Error('Stripe coupon error (500)');

    const failed = await deliver('evt_1', 'checkout.session.completed', 'paid');
    expect(failed.status).toBe(500);
    expect(state.processedEventIds.has('evt_1')).toBe(false);
    expect(state.sent).toHaveLength(0);
    expect(String(logged.mock.calls[0][0])).toContain('"eventId":"evt_1"');
    logged.mockRestore();

    state.mintError = null;
    const retried = await deliver('evt_1', 'checkout.session.completed', 'paid');
    expect(await retried.json()).toEqual({ received: true, duplicate: false });
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0].textBody).toContain('CREDIT-1');
  });

  it('carries unused pack credit over when a subscription checkout completes, and still applies the plan', async () => {
    const response = await deliverObject('evt_sub', 'checkout.session.completed', {
      id: 'cs_sub_9',
      mode: 'subscription',
      customer: 'cus_9',
    });
    expect(await response.json()).toEqual({ received: true, duplicate: false });
    expect(state.rolledOver).toEqual(['cs_sub_9']);
    expect(state.subscriptionEvents).toEqual(['checkout.session.completed']);
    expect(state.minted).toHaveLength(0);
  });

  it('voids the pack credit on charge.refunded', async () => {
    const response = await deliverObject('evt_refund', 'charge.refunded', {
      id: 'ch_1',
      refunded: true,
      payment_intent: 'pi_1',
    });
    expect(await response.json()).toEqual({ received: true, duplicate: false });
    expect(state.voided).toEqual(['ch_1']);
  });
});
