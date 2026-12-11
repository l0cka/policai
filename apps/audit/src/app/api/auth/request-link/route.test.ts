import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  allowSignInRequest: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  allowSignInRequest: mocks.allowSignInRequest,
}));

vi.mock('@/lib/db', () => ({
  withDbTransaction: () => {
    throw new Error('database must not be reached');
  },
}));

import { POST } from './route';

const ORIGINAL_ENV = {
  AUDIT_BETA_MODE: process.env.AUDIT_BETA_MODE,
  AUDIT_BETA_ALLOWED_EMAILS: process.env.AUDIT_BETA_ALLOWED_EMAILS,
};

beforeEach(() => {
  mocks.allowSignInRequest.mockReset();
  process.env.AUDIT_BETA_MODE = '1';
  process.env.AUDIT_BETA_ALLOWED_EMAILS = 'invited@policai.org';
});

afterEach(() => {
  if (ORIGINAL_ENV.AUDIT_BETA_MODE === undefined) delete process.env.AUDIT_BETA_MODE;
  else process.env.AUDIT_BETA_MODE = ORIGINAL_ENV.AUDIT_BETA_MODE;
  if (ORIGINAL_ENV.AUDIT_BETA_ALLOWED_EMAILS === undefined) {
    delete process.env.AUDIT_BETA_ALLOWED_EMAILS;
  } else {
    process.env.AUDIT_BETA_ALLOWED_EMAILS = ORIGINAL_ENV.AUDIT_BETA_ALLOWED_EMAILS;
  }
});

describe('POST /api/auth/request-link beta allowlist rate limiting', () => {
  it('enforces rate limiting before checking AUDIT_BETA_ALLOWED_EMAILS', async () => {
    mocks.allowSignInRequest.mockResolvedValue(false);

    const res = await POST(
      new Request('https://audit.policai.org/api/auth/request-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'stranger@example.com',
          acceptTerms: true,
        }),
      }),
    );

    expect(res.status).toBe(429);
    expect(mocks.allowSignInRequest).toHaveBeenCalledTimes(1);
    expect(mocks.allowSignInRequest).toHaveBeenCalledWith(
      expect.any(Request),
      'stranger@example.com',
    );
  });

  it('rejects non-invited emails with 403 after passing the rate limit', async () => {
    mocks.allowSignInRequest.mockResolvedValue(true);

    const res = await POST(
      new Request('https://audit.policai.org/api/auth/request-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'stranger@example.com',
          acceptTerms: true,
        }),
      }),
    );

    expect(res.status).toBe(403);
    expect(mocks.allowSignInRequest).toHaveBeenCalledTimes(1);
  });
});
