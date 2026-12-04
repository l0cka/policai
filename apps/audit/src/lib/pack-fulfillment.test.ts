import { describe, expect, it, vi } from 'vitest';
import type { AuditCatalog } from './catalog';
import type { DbQuery } from './db';
import {
  fulfillPaidCheckoutSession,
  getPaidPackByToken,
  parseSessionScope,
} from './pack-fulfillment';
import { derivePackDownloadToken, hashToken, retrieveCheckoutSession } from './stripe';

const CATALOG: AuditCatalog = {
  catalogVersion: 'f'.repeat(64),
  generatedAt: '2026-12-01T00:00:00.000Z',
  policies: [
    {
      id: 'nsw-sc-gen-23',
      title: 'NSW Supreme Court Practice Note SC Gen 23',
      jurisdiction: 'nsw',
      type: 'practice_note',
      status: 'active',
      themes: ['courts-tribunals'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      revisionHash: 'a'.repeat(64),
      sourceContentHash: 'b'.repeat(64),
    },
  ],
  ruleScopes: [
    {
      policyId: 'nsw-sc-gen-23',
      kind: 'rule',
      legalForce: 'binding',
      appliesTo: ['court_user'],
    },
  ],
  obligations: [],
};

describe('pack fulfillment, token lookup, and Stripe session retrieval', () => {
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

  it('loads frozen paid pack metadata by token, enforces expiry, and never exposes secrets', async () => {
    const rawToken = 'valid-token-abcdefghijklmnopqrstuvwxyz';
    const expectedHash = hashToken(rawToken);
    const createdAt = '2026-12-01T00:00:00.000Z';
    const expiresAt = '2027-03-01T00:00:00.000Z';
    const nowActiveMs = Date.parse('2026-12-05T00:00:00.000Z');
    const nowExpiredMs = Date.parse('2027-03-05T00:00:00.000Z');

    const sqlSeen: string[] = [];
    const query: DbQuery = vi.fn(async (sql: string, values) => {
      sqlSeen.push(sql);
      if (values?.[0] !== expectedHash) {
        return { rows: [], rowCount: 0 } as never;
      }
      return {
        rows: [
          {
            purchaser_email: 'gc@firm.com.au',
            pack_kind: 'court_pack',
            scope_params: {
              packKind: 'court_pack',
              audiences: [],
              jurisdictions: [],
              policyIds: [],
            },
            created_at: createdAt,
            expires_at: expiresAt,
            credit_promo_code: 'PACK-CREDIT-1234',
            payload: CATALOG,
          },
        ],
        rowCount: 1,
      } as never;
    });

    const shortResult = await getPaidPackByToken(query, 'short', nowActiveMs);
    expect(shortResult).toEqual({ status: 'not_found' });

    const missingResult = await getPaidPackByToken(
      query,
      'missing-token-abcdefghijklmnopqrstuvwxyz',
      nowActiveMs,
    );
    expect(missingResult).toEqual({ status: 'not_found' });

    const activeResult = await getPaidPackByToken(query, rawToken, nowActiveMs);
    expect(activeResult.status).toBe('ok');
    if (activeResult.status === 'ok') {
      expect(activeResult.packKind).toBe('court_pack');
      expect(activeResult.purchaserEmail).toBe('gc@firm.com.au');
      expect(activeResult.createdAt).toBe(createdAt);
      expect(activeResult.expiresAt).toBe(expiresAt);
      expect(activeResult.creditPromoCode).toBe('PACK-CREDIT-1234');
      expect(activeResult.creditExpiresAt).toBe('2026-12-31T00:00:00.000Z');
      expect(activeResult.document.policies).toHaveLength(1);
      expect(JSON.stringify(activeResult)).not.toContain('download_token_hash');
      expect(JSON.stringify(activeResult)).not.toContain('stripe_checkout_session_id');
    }
    expect(sqlSeen.every((sql) => !sql.includes('stripe_checkout_session_id'))).toBe(true);

    const expiredResult = await getPaidPackByToken(query, rawToken, nowExpiredMs);
    expect(expiredResult).toEqual({
      status: 'expired',
      packKind: 'court_pack',
      createdAt,
      expiresAt,
    });
    expect(JSON.stringify(expiredResult)).not.toContain('gc@firm.com.au');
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
