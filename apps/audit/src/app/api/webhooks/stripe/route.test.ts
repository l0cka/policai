import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbQuery } from '@/lib/db';

const state = vi.hoisted(() => ({
  processedEventIds: new Set<string>(),
  packs: new Map<string, { creditPromoCode: string | null }>(),
  sent: [] as { to: string; textBody: string }[],
  minted: [] as string[],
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
  applySubscriptionWebhookEvent: async () => undefined,
  createPackCreditPromoCode: async ({ checkoutSessionId }: { checkoutSessionId: string }) => {
    const code = `CREDIT-${state.minted.length + 1}`;
    state.minted.push(checkoutSessionId);
    return code;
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

function deliver(eventId: string, type: string, paymentStatus: string) {
  return POST(
    new Request('https://audit.policai.org/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=x' },
      body: JSON.stringify({
        id: eventId,
        type,
        data: {
          object: {
            id: 'cs_test_1',
            mode: 'payment',
            payment_status: paymentStatus,
            customer_details: { email: 'gc@firm.com.au' },
            metadata: {},
          },
        },
      }),
    }),
  );
}

describe('Stripe webhook pack fulfilment', () => {
  beforeEach(() => {
    state.processedEventIds.clear();
    state.packs.clear();
    state.sent.length = 0;
    state.minted.length = 0;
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
});
