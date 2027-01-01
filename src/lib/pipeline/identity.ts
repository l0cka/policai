/**
 * The collector's declared identity: every retrieval path (plain HTTP, the
 * headless browser and Firecrawl) presents this token, with no way to opt
 * out. A source that refuses it is treated as blocked and moves to manual
 * tracking.
 */
export const COLLECTOR_IDENTITY_TOKEN = 'Policai/1.0 (+policai.org)';

/** Plain HTTP user agent (Node fetch and the HTTP/1.1 fallback). */
export const COLLECTOR_USER_AGENT = `Mozilla/5.0 (compatible; ${COLLECTOR_IDENTITY_TOKEN})`;

/**
 * Chrome version used when the rendering browser's own version is unknown:
 * Firecrawl's renderer, and a launched browser that does not report one.
 * Matches the playwright-core Chromium build audited on 2026-10-07.
 */
export const REFERENCE_CHROME_VERSION = '149.0.0.0';

function userAgentPlatform(): string {
  if (process.platform === 'darwin') return 'Macintosh; Intel Mac OS X 10_15_7';
  if (process.platform === 'win32') return 'Windows NT 10.0; Win64; x64';
  return 'X11; Linux x86_64';
}

/**
 * Reduced Chrome user agent for the given build plus the Policai token, so
 * client-hint headers stay consistent with the UA string; the default
 * headless user agent advertises "HeadlessChrome", which host-side
 * heuristics reject.
 */
export function browserUserAgent(chromeVersion: string): string {
  return `Mozilla/5.0 (${userAgentPlatform()}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36 ${COLLECTOR_IDENTITY_TOKEN}`;
}

export function firecrawlRequestHeaders(): Record<string, string> {
  return { 'User-Agent': browserUserAgent(REFERENCE_CHROME_VERSION) };
}
