import { getCloudflareContext } from '@opennextjs/cloudflare';

/** The Workers rate limiting binding declared under `ratelimits` in wrangler.jsonc. */
export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface CloudflareEnv {
  RATE_LIMIT_AUTH?: RateLimitBinding;
  RATE_LIMIT_CHECKOUT?: RateLimitBinding;
}

function readAuthLimiter(): RateLimitBinding | null {
  const onWorkers = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
  if (!onWorkers) return null;
  const binding = (getCloudflareContext().env as CloudflareEnv).RATE_LIMIT_AUTH;
  if (!binding) throw new Error('RATE_LIMIT_AUTH binding is missing on Workers.');
  return binding;
}

function readCheckoutLimiter(): RateLimitBinding | null {
  const onWorkers = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
  if (!onWorkers) return null;
  const binding = (getCloudflareContext().env as CloudflareEnv).RATE_LIMIT_CHECKOUT;
  if (!binding) throw new Error('RATE_LIMIT_CHECKOUT binding is missing on Workers.');
  return binding;
}

/** IPv6 hosts usually hold a whole /64, so the limit keys on that prefix. */
function clientKey(ip: string): string {
  if (!ip.includes(':')) return `ip4:${ip}`;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const missing = ip.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  const groups = [...headGroups, ...Array<string>(Math.max(missing, 0)).fill('0'), ...tailGroups];
  return `ip6:${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':')}`;
}

/**
 * Applies RATE_LIMIT_AUTH per client IP and per normalised email, so neither a
 * single client nor a spread of clients can flood one inbox. Outside Workers
 * (local dev and tests) there is no binding and every request is allowed.
 */
export async function allowSignInRequest(
  request: Request,
  normalisedEmail: string,
  limiter: RateLimitBinding | null = readAuthLimiter(),
): Promise<boolean> {
  if (!limiter) return true;
  const keys = [`email:${normalisedEmail}`];
  const ip = request.headers.get('cf-connecting-ip')?.trim();
  if (ip) keys.push(clientKey(ip));
  const results = await Promise.all(keys.map((key) => limiter.limit({ key })));
  return results.every((result) => result.success);
}

export async function allowCheckoutRequest(
  headersOrRequest: Request | Headers,
  scope: string,
  extraKeys: readonly string[] = [],
  limiter: RateLimitBinding | null = readCheckoutLimiter(),
): Promise<boolean> {
  if (!limiter) return true;
  const headers = headersOrRequest instanceof Request ? headersOrRequest.headers : headersOrRequest;
  const keys = extraKeys.map((extra) => `checkout:${scope}:${extra}`);
  const ip = headers.get('cf-connecting-ip')?.trim();
  keys.push(ip ? `checkout:${scope}:${clientKey(ip)}` : `checkout:${scope}:anon`);
  const results = await Promise.all(keys.map((key) => limiter.limit({ key })));
  return results.every((result) => result.success);
}
