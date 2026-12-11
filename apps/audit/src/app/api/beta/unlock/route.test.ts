import { afterEach, describe, expect, it } from 'vitest';
import { BETA_COOKIE_NAME, verifyBetaCookieToken } from '@/lib/beta-gate';
import { POST as lockPost } from '../lock/route';
import { POST as unlockPost } from './route';

const ORIGINAL_ENV = {
  AUDIT_BETA_MODE: process.env.AUDIT_BETA_MODE,
  AUDIT_BETA_ACCESS_CODE: process.env.AUDIT_BETA_ACCESS_CODE,
};

afterEach(() => {
  if (ORIGINAL_ENV.AUDIT_BETA_MODE === undefined) delete process.env.AUDIT_BETA_MODE;
  else process.env.AUDIT_BETA_MODE = ORIGINAL_ENV.AUDIT_BETA_MODE;
  if (ORIGINAL_ENV.AUDIT_BETA_ACCESS_CODE === undefined) delete process.env.AUDIT_BETA_ACCESS_CODE;
  else process.env.AUDIT_BETA_ACCESS_CODE = ORIGINAL_ENV.AUDIT_BETA_ACCESS_CODE;
});

function jsonPost(path: string, body: unknown, origin = 'https://audit.policai.org') {
  return new Request(`https://audit.policai.org${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify(body),
  });
}

describe('beta unlock and lock routes', () => {
  it('rejects wrong codes with 403 and fails closed with 503 when access code is unset', async () => {
    process.env.AUDIT_BETA_MODE = '1';
    delete process.env.AUDIT_BETA_ACCESS_CODE;

    const unconfigured = await unlockPost(jsonPost('/api/beta/unlock', { code: 'anything' }));
    expect(unconfigured.status).toBe(503);

    process.env.AUDIT_BETA_ACCESS_CODE = 'invite-42';
    const wrong = await unlockPost(jsonPost('/api/beta/unlock', { code: 'wrong' }));
    expect(wrong.status).toBe(403);
    expect(wrong.headers.get('set-cookie')).toBeNull();
  });

  it('sets a valid signed HttpOnly cookie on matching code and clears it on lock', async () => {
    process.env.AUDIT_BETA_MODE = '1';
    process.env.AUDIT_BETA_ACCESS_CODE = 'invite-42';

    const ok = await unlockPost(
      jsonPost('/api/beta/unlock', { code: 'invite-42', next: '/workspaces' }),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ unlocked: true, redirectTo: '/workspaces' });

    const setCookie = ok.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${BETA_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    const token = decodeURIComponent(setCookie.split(';')[0].split('=')[1]);
    expect(await verifyBetaCookieToken(token)).toBe(true);

    const locked = await lockPost(jsonPost('/api/beta/lock', {}));
    expect(locked.status).toBe(200);
    expect(locked.headers.get('set-cookie')).toContain('Max-Age=0');

    const crossLock = await lockPost(jsonPost('/api/beta/lock', {}, 'https://evil.example'));
    expect(crossLock.status).toBe(403);
    expect(crossLock.headers.get('set-cookie')).toBeNull();
  });

  it('returns 400 on malformed JSON bodies', async () => {
    process.env.AUDIT_BETA_MODE = '1';
    process.env.AUDIT_BETA_ACCESS_CODE = 'invite-42';

    const bad = await unlockPost(
      new Request('https://audit.policai.org/api/beta/unlock', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{invalid',
      }),
    );
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'Invalid JSON request body.' });
  });
});
