import { describe, expect, it, vi } from 'vitest';
import {
  assertOrgRole,
  AuthError,
  buildSessionCookie,
  consumeMagicLink,
  createMagicLink,
  MAGIC_LINKS_PER_EMAIL_PER_HOUR,
  hasMinimumRole,
  normalizeEmail,
  peekMagicLink,
  readSessionTokenFromCookieHeader,
  sanitizeRedirectPath,
  SESSION_COOKIE_NAME,
  type SessionContext,
} from './auth';
import type { DbQuery } from './db';
import { hashToken } from './stripe';

function makeContext(role: SessionContext['role']): SessionContext {
  const activeOrg = {
    id: 'org-1',
    name: 'Harbour Legal',
    slug: 'harbour-legal-abc123',
    abn: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    plan: 'team' as const,
    planStatus: 'active',
    billingInterval: 'month' as const,
    seatLimit: 10,
    role,
  };
  return {
    sessionId: 'sess-1',
    user: { id: 'user-1', email: 'counsel@harbour.com.au', displayName: null },
    activeOrg,
    role,
    orgs: [activeOrg],
  };
}

describe('auth, sessions, and RBAC', () => {
  it('normalizes valid emails and blocks open redirects', () => {
    expect(normalizeEmail('  GC@Firm.COM.AU ')).toBe('gc@firm.com.au');
    expect(() => normalizeEmail('not-an-email')).toThrow(/valid work email/i);
    expect(sanitizeRedirectPath('/workspaces/123')).toBe('/workspaces/123');
    expect(sanitizeRedirectPath('//evil.example/phish')).toBe('/workspaces');
    expect(sanitizeRedirectPath('https://evil.example')).toBe('/workspaces');
  });

  it('rejects redirect paths that a URL parser resolves to another origin', () => {
    for (const hostile of ['/\\evil.example', '/\t/evil.example', '/\n/evil.example', '\\\\evil.example']) {
      const safe = sanitizeRedirectPath(hostile);
      expect(new URL(safe, 'https://audit.policai.org').origin).toBe('https://audit.policai.org');
      expect(safe).toBe('/workspaces');
    }
    expect(sanitizeRedirectPath('/workspaces?tab=gaps#top')).toBe('/workspaces?tab=gaps#top');
  });

  it('enforces role hierarchy on assertOrgRole', () => {
    expect(hasMinimumRole('owner', 'auditor')).toBe(true);
    expect(hasMinimumRole('auditor', 'contributor')).toBe(true);
    expect(hasMinimumRole('contributor', 'auditor')).toBe(false);
    expect(hasMinimumRole('viewer', 'contributor')).toBe(false);

    expect(() => assertOrgRole(null, 'viewer')).toThrow(AuthError);
    expect(() => assertOrgRole(makeContext('viewer'), 'contributor')).toThrow(AuthError);
    expect(() => assertOrgRole(makeContext('auditor'), 'auditor')).not.toThrow();
  });

  it('parses and formats HttpOnly session cookies', () => {
    const cookie = buildSessionCookie('tok_abc12345678901234567890', new Date('2026-12-15T00:00:00Z'));
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=tok_abc12345678901234567890`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');

    expect(
      readSessionTokenFromCookieHeader(`other=1; ${SESSION_COOKIE_NAME}=tok_xyz; foo=bar`),
    ).toBe('tok_xyz');
    expect(readSessionTokenFromCookieHeader('other=1')).toBeNull();
    expect(readSessionTokenFromCookieHeader(`${SESSION_COOKIE_NAME}=%E0%A4%A`)).toBeNull();
  });

  it('peeks magic-link metadata without consuming the token', async () => {
    const queries: string[] = [];
    const query: DbQuery = vi.fn(async (sql: string) => {
      queries.push(sql);
      return {
        rows: [{ email: 'partner@firm.com.au', org_name: 'Firm LLP', redirect_to: '//evil.example' }],
        rowCount: 1,
      } as never;
    });

    const pending = await peekMagicLink(query, {
      token: 'tok_valid_magic_link_token_123456',
      nowMs: Date.UTC(2026, 11, 2, 0, 5, 0),
    });

    expect(pending).toEqual({
      email: 'partner@firm.com.au',
      orgName: 'Firm LLP',
      redirectTo: '/workspaces',
    });
    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toMatch(/UPDATE|DELETE|INSERT/i);
  });

  it('refuses a new magic link once an address had its hourly quota', async () => {
    const inserts: string[] = [];
    const query: DbQuery = vi.fn(async (sql: string, values) => {
      if (sql.includes('count(*)')) {
        return { rows: [{ count: MAGIC_LINKS_PER_EMAIL_PER_HOUR }], rowCount: 1 } as never;
      }
      if (sql.includes('INSERT INTO magic_link_tokens')) inserts.push(String(values?.[1]));
      return { rows: [], rowCount: 1 } as never;
    });

    expect(await createMagicLink(query, { email: 'Victim@Example.com' })).toBeNull();
    expect(inserts).toEqual([]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE email = $1'),
      ['victim@example.com'],
    );
  });

  it('stores only hashed magic-link tokens and consumes them single-use', async () => {
    const storedHashes: string[] = [];
    const createQuery: DbQuery = vi.fn(async (sql: string, values) => {
      if (sql.includes('INSERT INTO magic_link_tokens')) storedHashes.push(String(values?.[0] ?? ''));
      return { rows: [], rowCount: 1 } as never;
    });

    const issued = await createMagicLink(createQuery, {
      email: 'partner@firm.com.au',
      orgName: 'Firm LLP',
      nowMs: Date.UTC(2026, 11, 2, 0, 0, 0),
    });
    if (!issued) throw new Error('expected a magic link');
    expect(storedHashes[0]).toBe(hashToken(issued.token));
    expect(storedHashes[0]).not.toBe(issued.token);

    let consumedOnce = false;
    const consumeQuery: DbQuery = vi.fn(async (sql: string) => {
      if (sql.includes('UPDATE magic_link_tokens')) {
        if (consumedOnce) return { rows: [], rowCount: 0 } as never;
        consumedOnce = true;
        return {
          rows: [{ email: 'partner@firm.com.au', org_name: 'Firm LLP', redirect_to: '/workspaces' }],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('INSERT INTO users')) {
        return {
          rows: [{ id: 'user-99', email: 'partner@firm.com.au', display_name: null }],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM org_invitations')) {
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('FROM memberships')) {
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('INSERT INTO organisations')) {
        return { rows: [{ id: 'org-99' }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 1 } as never;
    });

    const first = await consumeMagicLink(consumeQuery, {
      token: issued.token,
      nowMs: Date.UTC(2026, 11, 2, 0, 5, 0),
    });
    expect(first?.user.id).toBe('user-99');
    expect(first?.activeOrgId).toBe('org-99');
    expect(first?.sessionToken.length).toBeGreaterThan(20);

    const replay = await consumeMagicLink(consumeQuery, {
      token: issued.token,
      nowMs: Date.UTC(2026, 11, 2, 0, 6, 0),
    });
    expect(replay).toBeNull();
  });
});
