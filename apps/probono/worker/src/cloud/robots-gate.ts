import { COLLECTOR_USER_AGENT, publicFetch, readCapped, urlGate, type UrlGate } from '../lib/public-fetch.js';
import { parseRobots, ROBOTS_MAX_BYTES, robotsAllows, type RobotsRules } from '../lib/robots.js';

const PRODUCT_TOKEN = 'Policai';
const TIMEOUT_MS = 8_000;

export class RobotsDisallowedError extends Error {}

/** The host's rules, or null when it has none or they cannot be read. */
async function readRobots(origin: string): Promise<RobotsRules | null> {
  const url = `${origin}/robots.txt`;
  try {
    const res = await publicFetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': COLLECTOR_USER_AGENT, accept: 'text/plain,*/*;q=0.5' },
    });
    if (res.ok) return parseRobots((await readCapped(res, ROBOTS_MAX_BYTES)).toString('utf8'), PRODUCT_TOKEN);
    await res.body?.cancel().catch(() => undefined);
    // A 401 or 403 is a firewall refusing the reader, not a site without robots.txt.
    if (res.status < 400 || res.status >= 500 || res.status === 401 || res.status === 403) {
      console.warn(`[robots] unreachable, allowing: ${url} answered ${res.status}`);
    }
  } catch (err) {
    console.warn(`[robots] unreachable, allowing: ${url}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return null;
}

/**
 * Refuses URLs that the host's robots.txt disallows, as the main collector does
 * (src/lib/pipeline/host-gate.ts). Make one per run: it reads each host once.
 */
export function robotsGate(read: (origin: string) => Promise<RobotsRules | null> = readRobots): UrlGate {
  const hosts = new Map<string, Promise<RobotsRules | null>>();
  return async (url) => {
    let rules = hosts.get(url.origin);
    if (!rules) {
      // Outside the gate, or reading robots.txt would wait for itself.
      rules = urlGate.exit(() => read(url.origin));
      hosts.set(url.origin, rules);
    }
    const found = await rules;
    if (found && !robotsAllows(found, url)) {
      throw new RobotsDisallowedError(`${url.href} is disallowed by robots.txt for ${PRODUCT_TOKEN}`);
    }
  };
}
