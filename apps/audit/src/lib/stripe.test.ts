import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  createPackCheckoutSession,
  generateDownloadToken,
  hashToken,
  verifyStripeWebhookSignature,
} from './stripe';

describe('Stripe Checkout and webhook verification', () => {
  it('creates an AUD Stripe Checkout session with no tax calculation, ABN collection and an invoice', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = new URLSearchParams(String(init?.body ?? ''));
      expect(body.get('mode')).toBe('payment');
      expect(body.get('line_items[0][price_data][currency]')).toBe('aud');
      expect(body.get('line_items[0][price_data][unit_amount]')).toBe('24900');
      expect(body.has('line_items[0][price_data][tax_behavior]')).toBe(false);
      expect(body.has('automatic_tax[enabled]')).toBe(false);
      expect(body.get('tax_id_collection[enabled]')).toBe('true');
      expect(body.get('invoice_creation[enabled]')).toBe('true');
      expect(body.get('consent_collection[terms_of_service]')).toBe('required');
      expect(body.get('custom_text[terms_of_service_acceptance][message]')).toContain(
        '(https://audit.policai.org/terms)',
      );
      expect(body.get('metadata[pack_kind]')).toBe('court_pack');
      return new Response(
        JSON.stringify({ id: 'cs_test_123', url: 'https://checkout.stripe.com/c/pay/cs_test_123' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const session = await createPackCheckoutSession({
      secretKey: 'sk_test_123',
      scope: {
        packKind: 'court_pack',
        audiences: [],
        jurisdictions: [],
        policyIds: [],
      },
      customerEmail: 'partner@firm.com.au',
      successUrl: 'https://audit.policai.org/pack?purchased=1',
      cancelUrl: 'https://audit.policai.org/pack?pack=court',
      fetchImpl,
    });

    expect(session.id).toBe('cs_test_123');
    expect(session.url).toContain('checkout.stripe.com');
  });

  it('verifies valid Stripe webhook signatures and rejects tampered or stale signatures', () => {
    const secret = 'whsec_test_secret';
    const rawBody = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
    const now = 1_764_500_000;
    const sig = createHmac('sha256', secret).update(`${now}.${rawBody}`).digest('hex');

    expect(
      verifyStripeWebhookSignature(rawBody, `t=${now},v1=${sig}`, secret, now + 10),
    ).toBe(true);
    expect(
      verifyStripeWebhookSignature(rawBody, `t=${now},v1=${'0'.repeat(64)}`, secret, now + 10),
    ).toBe(false);
    expect(
      verifyStripeWebhookSignature(rawBody, `t=${now - 400},v1=${sig}`, secret, now),
    ).toBe(false);
    expect(verifyStripeWebhookSignature(rawBody, null, secret, now)).toBe(false);
  });

  it('hashes download tokens deterministically to SHA-256 hex', () => {
    const token = generateDownloadToken();
    expect(token.length).toBeGreaterThan(30);
    expect(hashToken(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken(token)).toBe(hashToken(token));
  });
});
