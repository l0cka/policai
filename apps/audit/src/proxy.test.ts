import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { BETA_COOKIE_NAME, createBetaCookieToken } from '@/lib/beta-gate';
import { proxy } from './proxy';

const ORIGINAL_ENV = {
  AUDIT_BETA_MODE: process.env.AUDIT_BETA_MODE,
  AUDIT_BETA_ACCESS_CODE: process.env.AUDIT_BETA_ACCESS_CODE,
  AUDIT_BETA_COOKIE_SECRET: process.env.AUDIT_BETA_COOKIE_SECRET,
};

afterEach(() => {
  if (ORIGINAL_ENV.AUDIT_BETA_MODE === undefined) delete process.env.AUDIT_BETA_MODE;
  else process.env.AUDIT_BETA_MODE = ORIGINAL_ENV.AUDIT_BETA_MODE;
  if (ORIGINAL_ENV.AUDIT_BETA_ACCESS_CODE === undefined) delete process.env.AUDIT_BETA_ACCESS_CODE;
  else process.env.AUDIT_BETA_ACCESS_CODE = ORIGINAL_ENV.AUDIT_BETA_ACCESS_CODE;
  if (ORIGINAL_ENV.AUDIT_BETA_COOKIE_SECRET === undefined) delete process.env.AUDIT_BETA_COOKIE_SECRET;
  else process.env.AUDIT_BETA_COOKIE_SECRET = ORIGINAL_ENV.AUDIT_BETA_COOKIE_SECRET;
});

describe('beta gate proxy', () => {
  it('passes every route through when AUDIT_BETA_MODE is disabled', async () => {
    delete process.env.AUDIT_BETA_MODE;
    const res = await proxy(new NextRequest('https://audit.policai.org/pricing'));
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });

  it('redirects gated pages to /?beta=required#beta-access and blocks gated APIs with 403', async () => {
    process.env.AUDIT_BETA_MODE = '1';
    process.env.AUDIT_BETA_ACCESS_CODE = 'beta-secret-code';

    const pageRes = await proxy(new NextRequest('https://audit.policai.org/pack?pack=court'));
    expect(pageRes.status).toBe(303);
    const location = new URL(pageRes.headers.get('location') ?? '');
    expect(location.pathname).toBe('/');
    expect(location.searchParams.get('beta')).toBe('required');
    expect(location.searchParams.get('next')).toBe('/pack?pack=court');
    expect(location.hash).toBe('#beta-access');

    const apiRes = await proxy(
      new NextRequest('https://audit.policai.org/api/checkout/pack', { method: 'POST' }),
    );
    expect(apiRes.status).toBe(403);
    expect(await apiRes.json()).toMatchObject({ code: 'BETA_ACCESS_REQUIRED' });
  });

  it('allows public preview, legal, and webhook routes without a beta cookie', async () => {
    process.env.AUDIT_BETA_MODE = '1';
    process.env.AUDIT_BETA_ACCESS_CODE = 'beta-secret-code';

    for (const path of ['/', '/demo', '/pack/sample', '/terms', '/privacy', '/api/webhooks/stripe', '/api/internal/drift-sync']) {
      const res = await proxy(new NextRequest(`https://audit.policai.org${path}`));
      expect(res.headers.get('x-middleware-next'), path).toBe('1');
    }
  });

  it('allows gated pages and APIs once a valid signed beta cookie is present and rejects forged cookies', async () => {
    process.env.AUDIT_BETA_MODE = '1';
    process.env.AUDIT_BETA_ACCESS_CODE = 'beta-secret-code';

    const forged = await proxy(
      new NextRequest('https://audit.policai.org/workspaces', {
        headers: { cookie: `${BETA_COOKIE_NAME}=forged.token; policai_audit_session=fake-session` },
      }),
    );
    expect(forged.status).toBe(303);

    const { token } = await createBetaCookieToken();
    const unlocked = await proxy(
      new NextRequest('https://audit.policai.org/workspaces', {
        headers: { cookie: `${BETA_COOKIE_NAME}=${encodeURIComponent(token)}` },
      }),
    );
    expect(unlocked.headers.get('x-middleware-next')).toBe('1');
  });
});
