import type { FirecrawlScrapeData, FirecrawlScrapeOptions } from '../lib/firecrawl-client.js';
import { decodeEntities } from '../lib/page-title.js';
import { htmlToText } from '../lib/page-text.js';
import { assertPublicUrl, COLLECTOR_USER_AGENT, publicFetch, readCapped } from '../lib/public-fetch.js';
import type { Browser } from './bindings.js';

const MAX_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const RETRY_DELAY_MS = 2_000;

const DROPPED = /<(script|style|noscript|svg|template|nav|footer|aside)\b[\s\S]*?<\/\1>/gi;

/**
 * Markdown in the shape Firecrawl gave: links keep their targets, headings keep
 * their hashes, and a card link that spans lines uses `\` breaks, which is what
 * `cleanListingTitle` reads to find the headline.
 */
export function htmlToMarkdown(html: string, baseUrl: string, { mainOnly = false } = {}): string {
  const main = mainOnly ? /<main\b[^>]*>([\s\S]*)<\/main>/i.exec(html)?.[1] : undefined;
  const source = mainOnly ? (main ?? html).replace(DROPPED, ' ') : html;
  const marked = source
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, level: string) => `<br>${'#'.repeat(Number(level))} `);
  const linked = marked.replace(
    /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi,
    (_, double: string | undefined, single: string | undefined, inner: string) => {
      const target = URL.parse(decodeEntities((double ?? single ?? '').trim()), baseUrl);
      const text = htmlToText(inner)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join('\\ ')
        .replace(/[[\]]/g, '');
      if (!target || !/^https?:$/.test(target.protocol)) return ` ${text} `;
      const href = target.href.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
      // Escaped once more because htmlToText below decodes the whole document.
      return ` [${text}](${href}) `.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    },
  );
  return htmlToText(linked);
}

async function render(browser: Browser, url: string, wait: Record<string, unknown>): Promise<string> {
  const response = await browser.quickAction('content', { url, userAgent: COLLECTOR_USER_AGENT, ...wait });
  if (!response.ok) {
    throw new Error(`browser ${response.status} for ${url}: ${(await response.text()).slice(0, 200)}`);
  }
  const body = (await response.json()) as { success?: boolean; result?: unknown };
  if (!body.success || typeof body.result !== 'string') throw new Error(`browser returned no page for ${url}`);
  return body.result;
}

/**
 * Stands in for Firecrawl. A plain GET goes first: its status says whether the
 * site refuses us, and a refusal ends the read there. Only then does Browser
 * Run render the page. If rendering fails, the plain page is used.
 */
export function browserScraper(browser: Browser, retryDelayMs = RETRY_DELAY_MS) {
  return async (url: string, options: FirecrawlScrapeOptions): Promise<FirecrawlScrapeData> => {
    const res = await publicFetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'user-agent': COLLECTOR_USER_AGENT, accept: 'text/html,application/xhtml+xml' },
    });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || (type && !/text\/html|application\/xhtml|text\/plain/i.test(type))) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(res.ok ? `not a web page (${type}) at ${url}` : `page fetch ${res.status} for ${url}`);
    }
    const plain = (await readCapped(res, MAX_BYTES)).toString('utf8');
    const finalUrl = assertPublicUrl(res.url || url).href;

    let html = plain;
    try {
      html = await render(browser, finalUrl, { gotoOptions: { waitUntil: 'networkidle2', timeout: 30_000 } });
    } catch {
      // Some pages reload themselves mid-read, and the browser allows a limited
      // number of calls a second. Both pass on a second, slower try.
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      try {
        html = await render(browser, finalUrl, {
          gotoOptions: { waitUntil: 'domcontentloaded', timeout: 30_000 },
          waitForTimeout: 4_000,
        });
      } catch (err) {
        console.warn(`[scrape] using the plain page: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return {
      markdown: options.formats.includes('markdown')
        // Main content by default, as Firecrawl has it: a listing's menu links
        // can match its item pattern.
        ? htmlToMarkdown(html, finalUrl, { mainOnly: options.onlyMainContent ?? true })
        : undefined,
      rawHtml: options.formats.includes('rawHtml') ? html : undefined,
      metadata: { sourceURL: url, url: finalUrl },
    };
  };
}
