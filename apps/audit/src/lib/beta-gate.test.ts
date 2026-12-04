import { describe, expect, it } from 'vitest';
import {
  BETA_COOKIE_NAME,
  buildBetaCookieHeader,
  buildClearBetaCookieHeader,
  classifyBetaRoute,
  createBetaCookieToken,
  isBetaEmailAllowed,
  isBetaModeEnabled,
  readBetaConfig,
  readBetaCookieFromHeader,
  sanitizeBetaRedirectPath,
  verifyBetaAccessCode,
  verifyBetaCookieToken,
} from './beta-gate';

describe('beta-gate configuration and email allowlist', () => {
  it('defaults to disabled when AUDIT_BETA_MODE is unset or falsy', () => {
    expect(isBetaModeEnabled({})).toBe(false);
    expect(isBetaModeEnabled({ AUDIT_BETA_MODE: '0' })).toBe(false);
    expect(isBetaModeEnabled({ AUDIT_BETA_MODE: 'false' })).toBe(false);
    expect(isBetaModeEnabled({ AUDIT_BETA_MODE: '1' })).toBe(true);
    expect(isBetaModeEnabled({ AUDIT_BETA_MODE: 'TRUE' })).toBe(true);
  });

  it('parses exact addresses and domain rules for AUDIT_BETA_ALLOWED_EMAILS', () => {
    const env = {
      AUDIT_BETA_MODE: '1',
      AUDIT_BETA_ALLOWED_EMAILS: 'Daniel@Policai.org, @harbour.com.au;\nalice@example.com',
    };
    expect(readBetaConfig(env).allowedEmails).toEqual([
      'daniel@policai.org',
      '@harbour.com.au',
      'alice@example.com',
    ]);
    expect(isBetaEmailAllowed('daniel@policai.org', env)).toBe(true);
    expect(isBetaEmailAllowed('partner@harbour.com.au', env)).toBe(true);
    expect(isBetaEmailAllowed('stranger@other.com.au', env)).toBe(false);
    expect(isBetaEmailAllowed('stranger@other.com.au', { AUDIT_BETA_MODE: '1' })).toBe(true);
    expect(isBetaEmailAllowed('stranger@other.com.au', { AUDIT_BETA_MODE: '0' })).toBe(true);
  });
});

describe('beta-gate passcode and signed cookie tokens', () => {
  const env = {
    AUDIT_BETA_MODE: '1',
    AUDIT_BETA_ACCESS_CODE: 'policai-preview-2026',
    AUDIT_BETA_COOKIE_SECRET: 'extra-signing-salt',
  };

  it('verifies access codes in constant time and fails closed when unconfigured', async () => {
    expect(await verifyBetaAccessCode('policai-preview-2026', env)).toBe(true);
    expect(await verifyBetaAccessCode('  policai-preview-2026  ', env)).toBe(true);
    expect(await verifyBetaAccessCode('wrong-code', env)).toBe(false);
    expect(await verifyBetaAccessCode('', env)).toBe(false);
    expect(await verifyBetaAccessCode('anything', { AUDIT_BETA_MODE: '1' })).toBe(false);
  });

  it('signs and verifies cookie tokens and revokes them when access code rotates or expires', async () => {
    const now = Date.UTC(2026, 11, 4, 10, 0, 0);
    const { token, expiresAt } = await createBetaCookieToken(env, now);

    expect(await verifyBetaCookieToken(token, env, now + 60_000)).toBe(true);
    expect(await verifyBetaCookieToken(`${token}x`, env, now + 60_000)).toBe(false);
    expect(
      await verifyBetaCookieToken(token, { ...env, AUDIT_BETA_ACCESS_CODE: 'rotated-code' }, now),
    ).toBe(false);
    expect(await verifyBetaCookieToken(token, env, expiresAt.getTime() + 1_000)).toBe(false);

    const header = buildBetaCookieHeader(token, expiresAt, true);
    expect(header).toContain(`${BETA_COOKIE_NAME}=`);
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Secure');
    expect(readBetaCookieFromHeader(`other=1; ${header.split(';')[0]}`)).toBe(token);
    expect(buildClearBetaCookieHeader(true)).toContain('Max-Age=0');
  });
});

describe('beta-gate route classification and redirect sanitisation', () => {
  it('keeps public preview, legal, webhook, cron, and token-authenticated routes open', () => {
    const publicPaths = [
      '/',
      '/demo',
      '/pack/sample',
      '/terms',
      '/privacy',
      '/disclaimer',
      '/refunds',
      '/llms.txt',
      '/packs/abc123token',
      '/api/packs/abc123token',
      '/api/beta/unlock',
      '/api/beta/lock',
      '/api/webhooks/stripe',
      '/api/internal/drift-sync',
      '/api/auth/verify',
      '/api/auth/logout',
      '/api/v1/assessments',
      '/mcp',
      '/_next/static/chunk.js',
      '/images/brand/audit-hero-dark.webp',
    ];
    for (const pathname of publicPaths) {
      expect(classifyBetaRoute(pathname), pathname).toBe('public');
    }
  });

  it('gates commercial, login, and workspace pages and APIs', () => {
    for (const pathname of ['/pack', '/pricing', '/login', '/workspaces', '/workspaces/123']) {
      expect(classifyBetaRoute(pathname), pathname).toBe('gate_page');
    }
    for (const pathname of [
      '/api/checkout/pack',
      '/api/billing/checkout',
      '/api/billing/portal',
      '/api/auth/request-link',
      '/api/workspaces',
      '/api/workspaces/assessments',
    ]) {
      expect(classifyBetaRoute(pathname), pathname).toBe('gate_api');
    }
  });

  it('rejects open redirects and api paths in next redirect sanitization', () => {
    expect(sanitizeBetaRedirectPath('/workspaces')).toBe('/workspaces');
    expect(sanitizeBetaRedirectPath('/pack?pack=court')).toBe('/pack?pack=court');
    expect(sanitizeBetaRedirectPath('https://evil.example/phish')).toBe('/');
    expect(sanitizeBetaRedirectPath('//evil.example')).toBe('/');
    expect(sanitizeBetaRedirectPath('/api/checkout/pack')).toBe('/');
  });
});
