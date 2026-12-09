import { getCloudflareContext } from '@opennextjs/cloudflare';

export interface BetaRateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

function readBetaAuthLimiter(): BetaRateLimitBinding | null {
  const onWorkers =
    typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
  if (!onWorkers) return null;
  const binding = (getCloudflareContext().env as { RATE_LIMIT_AUTH?: BetaRateLimitBinding })
    .RATE_LIMIT_AUTH;
  if (!binding) return null;
  return binding;
}

function clientIpKey(ip: string): string {
  if (!ip.includes(':')) return `beta:ip4:${ip}`;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const missing = ip.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  const groups = [
    ...headGroups,
    ...Array<string>(Math.max(missing, 0)).fill('0'),
    ...tailGroups,
  ];
  return `beta:ip6:${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')}`;
}

export async function allowBetaUnlockRequest(
  request: Request,
  limiter: BetaRateLimitBinding | null = readBetaAuthLimiter(),
): Promise<boolean> {
  if (!limiter) return true;
  const ip = request.headers.get('cf-connecting-ip')?.trim();
  const key = ip ? clientIpKey(ip) : 'beta:ip:unknown';
  const result = await limiter.limit({ key });
  return result.success;
}
