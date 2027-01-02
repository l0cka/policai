import { assertPublicDestination, assertPublicScrape, type ScrapeMetadata } from './public-fetch.js';

export type FirecrawlFormat = 'markdown' | 'rawHtml';

export type FirecrawlScrapeOptions = {
  formats: FirecrawlFormat[];
  onlyMainContent?: boolean;
  timeoutMs?: number;
};

export type FirecrawlScrapeData = {
  markdown?: string;
  rawHtml?: string;
  metadata?: ScrapeMetadata;
};

const DEFAULT_FIRECRAWL_URL = 'http://127.0.0.1:3003';
const DEFAULT_TIMEOUT_MS = 60_000;

type Scraper = (url: string, options: FirecrawlScrapeOptions) => Promise<FirecrawlScrapeData>;

let replacement: Scraper | undefined;

/** The Cloudflare Worker has no Firecrawl; it reads pages with its own browser. */
export function replaceScraper(scraper: Scraper | undefined): void {
  replacement = scraper;
}

export async function scrapeViaFirecrawl(
  url: string,
  options: FirecrawlScrapeOptions,
): Promise<FirecrawlScrapeData> {
  if (replacement) return replacement(url, options);
  await assertPublicDestination(url);
  const base = process.env.FIRECRAWL_URL ?? DEFAULT_FIRECRAWL_URL;
  const payload: { url: string; formats: FirecrawlFormat[]; onlyMainContent?: boolean } = {
    url,
    formats: options.formats,
  };
  if (options.onlyMainContent !== undefined) payload.onlyMainContent = options.onlyMainContent;
  const res = await fetch(`${base}/v1/scrape`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer self-hosted' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`page fetch ${res.status} for ${url}`);
  const body = (await res.json()) as { data?: FirecrawlScrapeData };
  await assertPublicScrape(body.data?.metadata);
  return body.data ?? {};
}
