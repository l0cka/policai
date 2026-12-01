import { describe, expect, it, vi } from 'vitest';
import type { AuditCatalog } from './catalog';
import type { DbQuery } from './db';
import { fulfillPaidCheckoutSession, parseSessionScope } from './pack-fulfillment';
import { derivePackDownloadToken, hashToken, retrieveCheckoutSession } from './stripe';

const CATALOG: AuditCatalog = {
  catalogVersion: 'f'.repeat(64),
  generatedAt: '2026-12-01T00:00:00.000Z',
  policies: [],
  ruleScopes: [],
  obligations: [],
};

describe('pack fulfillment and Stripe session retrieval', () => {
  it('parses session metadata into PackScopeParams', () => {
    expect(
      parseSessionScope({
        pack_kind: 'court_pack',
        audiences: 'court_user, judicial_officer',
        jurisdictions: 'nsw,vic',
        policy_ids: '',
      }),
    ).toEqual({
      packKind: 'court_pack',
      audiences: ['court_user', 'judicial_officer'],
      jurisdictions: ['nsw', 'vic'],
      policyIds: [],
    });
  });

  it('derives the same download token across webhook and success-page fulfillment without rotating it', async () => {
    const secret = 'sk_test_signing_secret';
    const expectedToken = derivePackDownloadToken('cs_test_1', secret);
    const expectedHash = hashToken(expectedToken);

    const insertQuery: DbQuery = vi.fn(async (sql: string) => {
      if (sql.includes('RETURNING download_token_hash')) {
        return { rows: [{ download_token_hash: expectedHash }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    });

    const first = await fulfillPaidCheckoutSession({
      query: insertQuery,
      session: {
        sessionId: 'cs_test_1',
        purchaserEmail: 'buyer@firm.com.au',
        metadata: { pack_kind: 'court_pack' },
      },
      catalog: CATALOG,
      tokenSecret: secret,
    });
    expect(first.created).toBe(true);
    expect(first.token).toBe(expectedToken);

    const existingQuery: DbQuery = vi.fn(async (sql: string) => {
      if (sql.includes('RETURNING download_token_hash')) {
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('SELECT download_token_hash')) {
        return { rows: [{ download_token_hash: expectedHash }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    });

    const repeat = await fulfillPaidCheckoutSession({
      query: existingQuery,
      session: {
        sessionId: 'cs_test_1',
        purchaserEmail: 'buyer@firm.com.au',
        metadata: { pack_kind: 'court_pack' },
      },
      catalog: CATALOG,
      tokenSecret: secret,
    });
    expect(repeat.created).toBe(false);
    expect(repeat.token).toBe(expectedToken);

    const rotatedSecret = await fulfillPaidCheckoutSession({
      query: existingQuery,
      session: {
        sessionId: 'cs_test_1',
        purchaserEmail: 'buyer@firm.com.au',
        metadata: { pack_kind: 'court_pack' },
      },
      catalog: CATALOG,
      tokenSecret: 'sk_test_rotated_secret',
    });
    expect(rotatedSecret.created).toBe(false);
    expect(rotatedSecret.token).toBeNull();
  });

  it('retrieves and normalizes a paid Stripe Checkout session', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: 'cs_test_paid',
          mode: 'payment',
          payment_status: 'paid',
          customer_details: { email: 'gc@corp.com.au' },
          metadata: { pack_kind: 'organisation_pack' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;

    const session = await retrieveCheckoutSession('cs_test_paid', 'sk_test_123', fetchImpl);
    expect(session).toEqual({
      id: 'cs_test_paid',
      mode: 'payment',
      paymentStatus: 'paid',
      customerEmail: 'gc@corp.com.au',
      metadata: { pack_kind: 'organisation_pack' },
    });
  });
});
