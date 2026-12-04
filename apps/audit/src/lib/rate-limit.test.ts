import { describe, expect, it } from 'vitest';
import {
  allowCheckoutRequest,
  allowSignInRequest,
  type RateLimitBinding,
} from './rate-limit';

function fixedWindowLimiter(limit: number): RateLimitBinding {
  const counts = new Map<string, number>();
  return {
    async limit({ key }) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return { success: next <= limit };
    },
  };
}

function signInRequest(ip: string) {
  return new Request('https://audit.policai.org/api/auth/request-link', {
    method: 'POST',
    headers: { 'cf-connecting-ip': ip },
  });
}

describe('sign-in rate limit', () => {
  it('stops one address being mailed past the limit, whatever IP asks', async () => {
    const limiter = fixedWindowLimiter(3);
    const results = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await allowSignInRequest(signInRequest(`203.0.113.${i}`), 'victim@example.com', limiter));
    }
    expect(results).toEqual([true, true, true, false]);
  });

  it('stops one IP asking past the limit, whatever address it names', async () => {
    const limiter = fixedWindowLimiter(3);
    const results = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await allowSignInRequest(signInRequest('203.0.113.9'), `user${i}@example.com`, limiter));
    }
    expect(results).toEqual([true, true, true, false]);
  });

  it('counts every address in one IPv6 /64 as one client', async () => {
    const limiter = fixedWindowLimiter(3);
    const sources = ['2001:db8:1:2::1', '2001:db8:1:2::2', '2001:0db8:1:2:aa::9', '2001:db8:1:2:ffff:ffff:ffff:ffff'];
    const results = [];
    for (const [i, ip] of sources.entries()) {
      results.push(await allowSignInRequest(signInRequest(ip), `user${i}@example.com`, limiter));
    }
    expect(results).toEqual([true, true, true, false]);
  });

  it('allows every request when no limiter is bound outside Workers', async () => {
    expect(await allowSignInRequest(signInRequest('203.0.113.9'), 'a@example.com', null)).toBe(true);
  });

  it('enforces checkout rate limits on both Request and Headers inputs', async () => {
    const limiter = fixedWindowLimiter(2);
    const req = new Request('https://audit.policai.org/api/checkout/pack', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '203.0.113.55' },
    });
    expect(await allowCheckoutRequest(req, 'pack', [], limiter)).toBe(true);
    expect(await allowCheckoutRequest(req, 'pack', [], limiter)).toBe(true);
    expect(await allowCheckoutRequest(req, 'pack', [], limiter)).toBe(false);

    const claimHeaders = new Headers({ 'cf-connecting-ip': '2001:db8:9:10::1' });
    const claimHeaders2 = new Headers({ 'cf-connecting-ip': '2001:db8:9:10::99' });
    expect(await allowCheckoutRequest(claimHeaders, 'pack-claim', [], limiter)).toBe(true);
    expect(await allowCheckoutRequest(claimHeaders2, 'pack-claim', [], limiter)).toBe(true);
    expect(await allowCheckoutRequest(claimHeaders2, 'pack-claim', [], limiter)).toBe(false);
    expect(await allowCheckoutRequest(claimHeaders, 'pack-claim', [], null)).toBe(true);
  });
});
