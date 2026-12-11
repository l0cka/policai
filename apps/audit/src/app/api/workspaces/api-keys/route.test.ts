import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrgRole, SessionContext } from '@/lib/auth';
import type { DbQuery } from '@/lib/db';

const state = vi.hoisted(() => ({
  session: null as SessionContext | null,
  dbRun: null as null | ((fn: (query: DbQuery) => unknown) => unknown),
}));

vi.mock('@/lib/db', () => ({
  withDb: (fn: (query: DbQuery) => unknown) => state.dbRun!(fn),
  withDbTransaction: (fn: (query: DbQuery) => unknown) => state.dbRun!(fn),
}));

vi.mock('@/lib/session', () => ({
  getCurrentSession: async () => state.session,
}));

import { DELETE as deleteKey } from './[keyId]/route';
import { GET as listKeys, POST as createKey } from './route';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const KEY_ID = '33333333-3333-4333-8333-333333333333';

function makeSession(
  role: OrgRole,
  plan: 'free' | 'team' = 'team',
  planStatus = 'active',
): SessionContext {
  const org: SessionContext['activeOrg'] = {
    id: ORG_ID,
    name: 'Harbour Legal',
    slug: 'harbour-legal',
    abn: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    plan,
    planStatus,
    billingInterval: 'month',
    seatLimit: 10,
    role,
  };
  return {
    sessionId: 'sess-1',
    user: { id: USER_ID, email: `${role}@harbour.example`, displayName: null },
    activeOrg: org,
    role,
    orgs: [org],
  };
}

const SAME_ORIGIN = 'https://audit.policai.org';

describe('/api/workspaces/api-keys management routes', () => {
  beforeEach(() => {
    process.env.AUDIT_APP_ORIGIN = SAME_ORIGIN;
    state.session = makeSession('auditor');
    state.dbRun = () => {
      throw new Error('database must not be reached');
    };
  });

  it('requires authentication and auditor/owner role', async () => {
    state.session = null;
    const unauth = await listKeys(new Request('https://audit.policai.org/api/workspaces/api-keys'));
    expect(unauth.status).toBe(401);

    for (const role of ['viewer', 'contributor'] as const) {
      state.session = makeSession(role);
      const getRes = await listKeys(
        new Request('https://audit.policai.org/api/workspaces/api-keys'),
      );
      expect(getRes.status).toBe(403);

      const postRes = await createKey(
        new Request('https://audit.policai.org/api/workspaces/api-keys', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: SAME_ORIGIN },
          body: JSON.stringify({
            name: 'Blocked Key',
            role: 'viewer',
            scopes: ['read:assessments'],
          }),
        }),
      );
      expect(postRes.status).toBe(403);

      const delRes = await deleteKey(
        new Request(`https://audit.policai.org/api/workspaces/api-keys/${KEY_ID}`, {
          method: 'DELETE',
          headers: { origin: SAME_ORIGIN },
        }),
        { params: Promise.resolve({ keyId: KEY_ID }) },
      );
      expect(delRes.status).toBe(403);
    }
  });

  it('rejects cross-origin POST/DELETE, non-JSON Content-Type, and unentitled subscriptions', async () => {
    const crossPost = await createKey(
      new Request('https://audit.policai.org/api/workspaces/api-keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: JSON.stringify({
          name: 'Cross Origin Key',
          role: 'viewer',
          scopes: ['read:assessments'],
        }),
      }),
    );
    expect(crossPost.status).toBe(403);

    const crossDel = await deleteKey(
      new Request(`https://audit.policai.org/api/workspaces/api-keys/${KEY_ID}`, {
        method: 'DELETE',
        headers: { origin: 'https://evil.example' },
      }),
      { params: Promise.resolve({ keyId: KEY_ID }) },
    );
    expect(crossDel.status).toBe(403);

    const textPost = await createKey(
      new Request('https://audit.policai.org/api/workspaces/api-keys', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', origin: SAME_ORIGIN },
        body: JSON.stringify({
          name: 'Text Content-Type Key',
          role: 'viewer',
          scopes: ['read:assessments'],
        }),
      }),
    );
    expect(textPost.status).toBe(400);

    state.session = makeSession('owner', 'team', 'past_due');
    state.dbRun = (fn) => fn((async () => ({ rows: [], rowCount: 0 })) as unknown as DbQuery);
    const delinquentRes = await createKey(
      new Request('https://audit.policai.org/api/workspaces/api-keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SAME_ORIGIN },
        body: JSON.stringify({
          name: 'Past Due Key',
          role: 'viewer',
          scopes: ['read:assessments'],
        }),
      }),
    );
    expect(delinquentRes.status).toBe(429);
  });

  it('creates a key returning plaintext once, rejects auditor/owner roles, and revokes keys', async () => {
    state.dbRun = (fn) =>
      fn((async (sql: string, values: readonly unknown[] = []) => {
        if (sql.includes('SELECT COUNT(*) AS count')) {
          return { rows: [{ count: '0' }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO api_keys')) {
          return {
            rows: [
              {
                id: KEY_ID,
                org_id: values[0],
                created_by: values[1],
                name: values[2],
                key_prefix: values[3],
                role: values[5],
                scopes: values[6],
                last_used_at: null,
                expires_at: values[7],
                revoked_at: null,
                created_at: values[8],
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('UPDATE api_keys') && sql.includes('SET revoked_at')) {
          return { rows: [{ id: KEY_ID, revoked_at: '2026-12-04T09:30:00.000Z' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }) as unknown as DbQuery);

    const forbiddenRole = await createKey(
      new Request('https://audit.policai.org/api/workspaces/api-keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SAME_ORIGIN },
        body: JSON.stringify({
          name: 'Attempted Auditor Key',
          role: 'auditor',
          scopes: ['read:assessments'],
        }),
      }),
    );
    expect(forbiddenRole.status).toBe(400);
    expect((await forbiddenRole.json()).error).toMatch(/Human-Attestation Guardrail/i);

    const createdRes = await createKey(
      new Request('https://audit.policai.org/api/workspaces/api-keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SAME_ORIGIN },
        body: JSON.stringify({
          name: 'MCP Automation Key',
          role: 'contributor',
          scopes: ['read:assessments', 'write:reviews'],
        }),
      }),
    );
    expect(createdRes.status).toBe(201);
    const createdBody = await createdRes.json();
    expect(createdBody.plaintextKey).toMatch(/^pa_live_[0-9a-f]{48}$/);
    expect(createdBody.apiKey.id).toBe(KEY_ID);
    expect(createdBody.apiKey.role).toBe('contributor');

    const revokedRes = await deleteKey(
      new Request(`https://audit.policai.org/api/workspaces/api-keys/${KEY_ID}`, {
        method: 'DELETE',
        headers: { origin: SAME_ORIGIN },
      }),
      { params: Promise.resolve({ keyId: KEY_ID }) },
    );
    expect(revokedRes.status).toBe(200);
    expect(await revokedRes.json()).toEqual({
      revoked: true,
      keyId: KEY_ID,
      revokedAt: '2026-12-04T09:30:00.000Z',
    });
  });

  it('returns migrationPending cleanly on GET when 42P01 occurs', async () => {
    state.dbRun = (fn) =>
      fn((async () => {
        const err = new Error('relation "api_keys" does not exist') as Error & { code: string };
        err.code = '42P01';
        throw err;
      }) as unknown as DbQuery);

    const res = await listKeys(new Request('https://audit.policai.org/api/workspaces/api-keys'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.keys).toEqual([]);
    expect(body.migrationPending).toBe(true);
  });
});
