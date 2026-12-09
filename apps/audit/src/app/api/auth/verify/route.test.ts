import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbQuery } from '@/lib/db';

const state = vi.hoisted(() => ({
  dbRun: null as null | ((fn: (query: DbQuery) => unknown) => unknown),
}));

vi.mock('@/lib/db', () => ({
  withDb: (fn: (query: DbQuery) => unknown) => state.dbRun!(fn),
  withDbTransaction: (fn: (query: DbQuery) => unknown) => state.dbRun!(fn),
}));

import { GET, POST } from './route';

const VALID_TOKEN = 'tok_magic_link_verification_1234567890';

describe('/api/auth/verify non-consuming GET and same-origin POST', () => {
  beforeEach(() => {
    process.env.AUDIT_APP_ORIGIN = 'https://audit.policai.org';
    state.dbRun = () => {
      throw new Error('database must not be reached');
    };
  });

  it('renders a non-consuming confirmation page with destination email and security headers on GET', async () => {
    const executedSql: string[] = [];
    state.dbRun = (fn) =>
      fn((async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes('SELECT email, org_name, redirect_to')) {
          return {
            rows: [
              {
                email: 'gc+audit@harbour.com.au',
                org_name: 'Harbour Legal',
                redirect_to: '/workspaces',
              },
            ],
            rowCount: 1,
          };
        }
        throw new Error(`unexpected SQL on GET: ${sql}`);
      }) as unknown as DbQuery);

    const res = await GET(
      new Request(`https://audit.policai.org/api/auth/verify?token=${VALID_TOKEN}`),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('same-origin');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('set-cookie')).toBeNull();
    const html = await res.text();
    expect(html).toContain('gc+audit@harbour.com.au');
    expect(html).toContain('<form method="post" action="/api/auth/verify">');
    expect(html).toContain(`value="${VALID_TOKEN}"`);
    expect(executedSql.some((sql) => /UPDATE|INSERT|DELETE/i.test(sql))).toBe(false);
  });

  it('rejects cross-origin, sibling-site, and originless POST requests with 403 without consuming the token', async () => {
    const form = new URLSearchParams({ token: VALID_TOKEN }).toString();

    const badHeadersList: Record<string, string>[] = [
      { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' },
      { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://policai.org' },
      {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://audit.policai.org',
        'sec-fetch-site': 'same-site',
      },
      {
        'content-type': 'application/x-www-form-urlencoded',
        'sec-fetch-site': 'cross-site',
      },
      {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'null',
      },
      {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'null',
        'sec-fetch-site': 'cross-site',
      },
      { 'content-type': 'application/x-www-form-urlencoded' },
    ];

    for (const headers of badHeadersList) {
      const res = await POST(
        new Request('https://audit.policai.org/api/auth/verify', {
          method: 'POST',
          headers,
          body: form,
        }),
      );
      expect(res.status).toBe(403);
      expect(res.headers.get('set-cookie')).toBeNull();
    }
  });

  it('consumes the magic link and sets the session cookie on same-origin POST', async () => {
    state.dbRun = (fn) =>
      fn((async (sql: string) => {
        if (sql.includes('UPDATE magic_link_tokens')) {
          return {
            rows: [
              {
                email: 'gc@harbour.com.au',
                org_name: 'Harbour Legal',
                redirect_to: '/workspaces',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('INSERT INTO users')) {
          return {
            rows: [{ id: 'user-1', email: 'gc@harbour.com.au', display_name: null }],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM org_invitations')) {
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('FROM memberships')) {
          return { rows: [{ org_id: 'org-1' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }) as unknown as DbQuery);

    const res = await POST(
      new Request('https://audit.policai.org/api/auth/verify', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://audit.policai.org',
          'sec-fetch-site': 'same-origin',
        },
        body: new URLSearchParams({ token: VALID_TOKEN }).toString(),
      }),
    );

    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://audit.policai.org/workspaces');
    expect(res.headers.get('set-cookie')).toContain('policai_audit_session=');
  });

  it('accepts a same-origin POST when a browser sends Origin: null with Sec-Fetch-Site: same-origin', async () => {
    state.dbRun = (fn) =>
      fn((async (sql: string) => {
        if (sql.includes('UPDATE magic_link_tokens')) {
          return {
            rows: [
              {
                email: 'gc@harbour.com.au',
                org_name: 'Harbour Legal',
                redirect_to: '/workspaces',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('INSERT INTO users')) {
          return {
            rows: [{ id: 'user-1', email: 'gc@harbour.com.au', display_name: null }],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM org_invitations')) {
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('FROM memberships')) {
          return { rows: [{ org_id: 'org-1' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }) as unknown as DbQuery);

    const res = await POST(
      new Request('https://audit.policai.org/api/auth/verify', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'null',
          'sec-fetch-site': 'same-origin',
        },
        body: new URLSearchParams({ token: VALID_TOKEN }).toString(),
      }),
    );

    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://audit.policai.org/workspaces');
    expect(res.headers.get('set-cookie')).toContain('policai_audit_session=');
  });
});
