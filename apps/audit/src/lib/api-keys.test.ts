import { describe, expect, it } from 'vitest';
import {
  API_KEY_PREFIX,
  API_PLAN_QUOTAS,
  assertAgentAllowedGapStatus,
  assertApiKeyRole,
  assertOrgApiQuota,
  authenticateBearerRequest,
  constantTimeEqualHex,
  createOrgApiKey,
  extractBearerToken,
  generateApiKey,
  getOrgApiUsageSummary,
  hashApiKey,
  listOrgApiKeys,
  QuotaExceededError,
  recordApiUsageEvent,
  resolveBearerApiKey,
  revokeOrgApiKey,
  validateApiKeyScopes,
} from './api-keys';
import { AuthError } from './auth';
import type { DbQuery } from './db';
import { ConflictError, ValidationError } from './errors';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const KEY_ID = '33333333-3333-4333-8333-333333333333';

function pgError(code: string): Error & { code: string } {
  const err = new Error(`pg error ${code}`) as Error & { code: string };
  err.code = code;
  return err;
}

describe('api-keys core service', () => {
  it('generates pa_live_ keys with SHA-256 hashes and constant-time comparison', async () => {
    const first = generateApiKey();
    const second = generateApiKey();

    expect(first.plaintextKey.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(first.plaintextKey.length).toBe(56);
    expect(first.keyPrefix).toBe(first.plaintextKey.slice(0, 16));
    expect(first.plaintextKey).not.toBe(second.plaintextKey);

    const hashA = await hashApiKey(first.plaintextKey);
    const hashA2 = await hashApiKey(first.plaintextKey);
    const hashB = await hashApiKey(second.plaintextKey);

    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(constantTimeEqualHex(hashA, hashA2)).toBe(true);
    expect(constantTimeEqualHex(hashA, hashB)).toBe(false);
    expect(constantTimeEqualHex(hashA, '')).toBe(false);
  });

  it('defines exact plan-bundled quotas for free, practitioner, team, and enterprise', () => {
    expect(API_PLAN_QUOTAS).toEqual({
      free: { maxKeys: 0, monthlyCalls: 0, monthlyTriages: 0, signedWebhooks: false },
      practitioner: { maxKeys: 2, monthlyCalls: 1000, monthlyTriages: 25, signedWebhooks: false },
      team: { maxKeys: 10, monthlyCalls: 10000, monthlyTriages: 150, signedWebhooks: true },
      enterprise: { maxKeys: null, monthlyCalls: 50000, monthlyTriages: 1000, signedWebhooks: true },
    });
  });

  it('enforces Human-Attestation Guardrail on key roles, scopes, and target statuses', () => {
    expect(assertApiKeyRole('viewer')).toBe('viewer');
    expect(assertApiKeyRole('contributor')).toBe('contributor');
    expect(() => assertApiKeyRole('auditor')).toThrow(ValidationError);
    expect(() => assertApiKeyRole('owner')).toThrow(ValidationError);

    expect(validateApiKeyScopes('viewer', ['read:assessments', 'read:drift'])).toEqual([
      'read:assessments',
      'read:drift',
    ]);
    expect(() => validateApiKeyScopes('viewer', ['write:reviews'])).toThrow(ValidationError);
    expect(() => validateApiKeyScopes('viewer', ['write:gaps'])).toThrow(ValidationError);
    expect(validateApiKeyScopes('contributor', ['read:assessments', 'write:reviews', 'write:gaps'])).toEqual([
      'read:assessments',
      'write:reviews',
      'write:gaps',
    ]);

    expect(() => assertAgentAllowedGapStatus('gap_identified')).not.toThrow();
    expect(() => assertAgentAllowedGapStatus(undefined)).not.toThrow();
    expect(() => assertAgentAllowedGapStatus('evidence_recorded')).toThrow(AuthError);
    expect(() => assertAgentAllowedGapStatus('not_applicable_documented')).toThrow(AuthError);
  });

  it('extracts Bearer tokens cleanly from Authorization headers', () => {
    expect(
      extractBearerToken(
        new Request('https://audit.policai.org/mcp', {
          headers: { Authorization: 'Bearer pa_live_abc123' },
        }),
      ),
    ).toBe('pa_live_abc123');
    expect(
      extractBearerToken(
        new Request('https://audit.policai.org/mcp', {
          headers: { authorization: 'bearer pa_live_xyz' },
        }),
      ),
    ).toBe('pa_live_xyz');
    expect(extractBearerToken(new Request('https://audit.policai.org/mcp'))).toBeNull();
    expect(
      extractBearerToken(
        new Request('https://audit.policai.org/mcp', {
          headers: { Authorization: 'Basic abc' },
        }),
      ),
    ).toBeNull();
  });

  it('creates, resolves, authenticates, and revokes keys with server-side org scoping', async () => {
    let storedRow: Record<string, unknown> | null = null;
    const query: DbQuery = (async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('SELECT COUNT(*) AS count') && sql.includes('FROM api_keys')) {
        return { rows: [{ count: storedRow ? '1' : '0' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO api_keys')) {
        storedRow = {
          id: KEY_ID,
          org_id: values[0],
          org_name: 'Harbour Legal',
          created_by: values[1],
          name: values[2],
          key_prefix: values[3],
          key_hash: values[4],
          role: values[5],
          scopes: values[6],
          last_used_at: null,
          expires_at: values[7],
          revoked_at: null,
          created_at: values[8],
          plan: 'team',
          plan_status: 'active',
        };
        return { rows: [storedRow], rowCount: 1 };
      }
      if (sql.includes('FROM api_keys k') && sql.includes('WHERE k.key_hash = $1')) {
        if (storedRow && storedRow.key_hash === values[0]) {
          return { rows: [storedRow], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('UPDATE api_keys SET last_used_at')) {
        if (storedRow) storedRow.last_used_at = values[2];
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM api_usage_events')) {
        return {
          rows: [{ total_calls: '12', doc_triages: '2', clause_searches: '3' }],
          rowCount: 1,
        };
      }
      if (sql.includes('UPDATE api_keys') && sql.includes('SET revoked_at')) {
        if (storedRow && storedRow.id === values[0] && storedRow.org_id === values[1]) {
          storedRow.revoked_at = '2026-12-04T09:00:00.000Z';
          return { rows: [{ id: KEY_ID, revoked_at: storedRow.revoked_at }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    const created = await createOrgApiKey(query, {
      orgId: ORG_ID,
      actorUserId: USER_ID,
      actorEmail: 'auditor@harbour.example',
      actorRole: 'auditor',
      plan: 'team',
      planStatus: 'active',
      name: 'CI Agent Key',
      role: 'contributor',
      scopes: ['read:assessments', 'write:reviews'],
    });

    expect(created.plaintextKey.startsWith('pa_live_')).toBe(true);
    expect(created.apiKey.role).toBe('contributor');
    expect(created.apiKey.keyPrefix).toBe(created.plaintextKey.slice(0, 16));

    const authed = await authenticateBearerRequest(
      new Request('https://audit.policai.org/api/v1/assessments', {
        headers: { Authorization: `Bearer ${created.plaintextKey}` },
      }),
      'read:assessments',
      { query },
    );
    expect(authed.orgId).toBe(ORG_ID);
    expect(authed.planTier).toBe('team');
    expect(authed.role).toBe('contributor');

    await expect(
      authenticateBearerRequest(
        new Request('https://audit.policai.org/api/v1/drift', {
          headers: { Authorization: `Bearer ${created.plaintextKey}` },
        }),
        'read:drift',
        { query },
      ),
    ).rejects.toThrow(/missing required scope/i);

    const revoked = await revokeOrgApiKey(query, {
      orgId: ORG_ID,
      keyId: KEY_ID,
      actorRole: 'owner',
    });
    expect(revoked?.id).toBe(KEY_ID);

    const afterRevoke = await resolveBearerApiKey(query, created.plaintextKey);
    expect(afterRevoke).toBeNull();
  });

  it('enforces hard monthly quotas and key limits with typed QuotaExceededError (429)', async () => {
    const query: DbQuery = (async (sql: string) => {
      if (sql.includes('FROM api_usage_events')) {
        return {
          rows: [{ total_calls: '1000', doc_triages: '25' }],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT COUNT(*) AS count') && sql.includes('FROM api_keys')) {
        return { rows: [{ count: '2' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    await expect(
      assertOrgApiQuota(query, { orgId: ORG_ID, planTier: 'free', metric: 'mcp_call' }),
    ).rejects.toThrow(QuotaExceededError);

    try {
      await assertOrgApiQuota(query, {
        orgId: ORG_ID,
        planTier: 'practitioner',
        metric: 'mcp_call',
      });
      expect.unreachable('should have thrown QuotaExceededError');
    } catch (error) {
      expect(error).toBeInstanceOf(QuotaExceededError);
      expect((error as QuotaExceededError).status).toBe(429);
      expect((error as QuotaExceededError).message).toMatch(/upgrade/i);
    }

    const triageLimitedQuery: DbQuery = (async () => ({
      rows: [{ total_calls: '100', doc_triages: '25' }],
      rowCount: 1,
    })) as unknown as DbQuery;

    await expect(
      assertOrgApiQuota(triageLimitedQuery, {
        orgId: ORG_ID,
        planTier: 'practitioner',
        metric: 'doc_triage',
      }),
    ).rejects.toThrow(/document triage quota/i);

    await expect(
      createOrgApiKey(query, {
        orgId: ORG_ID,
        actorUserId: USER_ID,
        actorRole: 'owner',
        plan: 'practitioner',
        planStatus: 'active',
        name: 'Third Key',
        role: 'viewer',
        scopes: ['read:assessments'],
      }),
    ).rejects.toThrow(QuotaExceededError);
  });

  it('downgrades delinquent or unentitled subscriptions to free quotas across key creation, usage, and Bearer auth', async () => {
    const query: DbQuery = (async (sql: string) => {
      if (sql.includes('FROM api_keys k')) {
        return {
          rows: [
            {
              id: KEY_ID,
              org_id: ORG_ID,
              org_name: 'Harbour Legal',
              created_by: USER_ID,
              name: 'CI Agent Key',
              key_prefix: `${API_KEY_PREFIX}12345678`,
              key_hash: await hashApiKey(`${API_KEY_PREFIX}${'a'.repeat(48)}`),
              role: 'viewer',
              scopes: ['read:assessments'],
              expires_at: null,
              revoked_at: null,
              plan: 'team',
              plan_status: 'past_due',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as DbQuery;

    await expect(
      createOrgApiKey(query, {
        orgId: ORG_ID,
        actorUserId: USER_ID,
        actorRole: 'owner',
        plan: 'team',
        planStatus: 'past_due',
        name: 'Delinquent Key',
        role: 'viewer',
        scopes: ['read:assessments'],
      }),
    ).rejects.toThrow(QuotaExceededError);

    const summary = await getOrgApiUsageSummary(query, {
      orgId: ORG_ID,
      plan: 'team',
      planStatus: 'canceled',
    });
    expect(summary.plan).toBe('free');
    expect(summary.quota.maxKeys).toBe(0);
    expect(summary.quota.monthlyCalls).toBe(0);

    const resolved = await resolveBearerApiKey(query, `${API_KEY_PREFIX}${'a'.repeat(48)}`);
    expect(resolved?.planTier).toBe('free');
    expect(resolved?.planStatus).toBe('past_due');

    await expect(
      authenticateBearerRequest(
        new Request('https://audit.policai.org/api/v1/assessments', {
          headers: { Authorization: `Bearer ${API_KEY_PREFIX}${'a'.repeat(48)}` },
        }),
        'read:assessments',
        { query },
      ),
    ).rejects.toThrow(QuotaExceededError);
  });

  it('handles Postgres 42P01 gracefully when migration 0008 is not yet applied', async () => {
    const missingTableQuery: DbQuery = (async () => {
      throw pgError('42P01');
    }) as unknown as DbQuery;

    expect(await listOrgApiKeys(missingTableQuery, ORG_ID)).toEqual({
      keys: [],
      migrationPending: true,
    });

    const summary = await getOrgApiUsageSummary(missingTableQuery, {
      orgId: ORG_ID,
      plan: 'team',
      planStatus: 'active',
    });
    expect(summary.migrationPending).toBe(true);
    expect(summary.monthlyCallsUsed).toBe(0);

    const quota = await assertOrgApiQuota(missingTableQuery, {
      orgId: ORG_ID,
      planTier: 'team',
      metric: 'mcp_call',
    });
    expect(quota.migrationPending).toBe(true);

    expect(
      await recordApiUsageEvent(missingTableQuery, {
        orgId: ORG_ID,
        apiKeyId: KEY_ID,
        routeOrTool: 'audit_list_assessments',
        metric: 'mcp_call',
      }),
    ).toBe(false);

    expect(await resolveBearerApiKey(missingTableQuery, `${API_KEY_PREFIX}${'a'.repeat(48)}`)).toBeNull();

    await expect(
      createOrgApiKey(missingTableQuery, {
        orgId: ORG_ID,
        actorUserId: USER_ID,
        actorRole: 'owner',
        plan: 'team',
        planStatus: 'active',
        name: 'First Key',
        role: 'viewer',
        scopes: ['read:assessments'],
      }),
    ).rejects.toThrow(ConflictError);
  });
});
