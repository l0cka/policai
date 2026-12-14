/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DecidedBlockError,
  RobotsDisallowedError,
  SourceFetchError,
} from './fetch';
import { extractRetrievedDocument } from './content';
import type { Admission, HostGate } from './host-gate';
import {
  isBrowserFallbackFutile,
  retrievalLadder,
  retrievedSourceFromFirecrawl,
} from './retrieval-ladder';
import type { WatchSource } from './sources';

const { scrapeWithFirecrawl } = vi.hoisted(() => ({
  scrapeWithFirecrawl: vi.fn(),
}));
vi.mock('./firecrawl', () => ({ scrapeWithFirecrawl }));

beforeEach(() => {
  scrapeWithFirecrawl.mockReset();
  scrapeWithFirecrawl.mockResolvedValue({
    ok: false,
    reason: 'unavailable',
    detail: 'not mocked for this test',
  });
});

const NOW = new Date('2026-07-10T00:00:00.000Z');

const HTML_SOURCE: WatchSource = {
  id: 'test-html',
  bodyId: 'test-body',
  name: 'Test HTML source',
  jurisdiction: 'federal',
  category: 'government',
  url: 'https://www.example.gov.au/news',
  kind: 'html-index',
  schedule: 'daily',
  enabled: true,
  automation: 'automatic',
};

const RSS_SOURCE: WatchSource = {
  id: 'test-rss',
  bodyId: 'test-body',
  name: 'Test RSS source',
  jurisdiction: 'federal',
  category: 'regulator',
  url: 'https://www.example.gov.au/rss',
  kind: 'rss',
  schedule: 'daily',
  enabled: true,
  automation: 'automatic',
};

const INDEX_HTML = `
<html><body>
  <main><ul class="news-list">
    <li>
      <a href="/news/ai-policy-framework">New AI policy framework released</a>
      <time datetime="2026-07-01">1 July 2026</time>
    </li>
    <li><a href="/news/seen-before">Existing AI governance standard update</a></li>
  </ul></main>
</body></html>
`;

const EMPTY_HTML = `
<html><body>
  <main><p>No announcements were published this week.</p></main>
</body></html>
`;

const RSS_XML = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <item>
    <title>Consultation opens on AI assurance guidance</title>
    <link>https://www.example.gov.au/media/ai-assurance-consultation</link>
    <pubDate>Thu, 09 Jul 2026 01:00:00 GMT</pubDate>
  </item>
</channel></rss>
`;

const EMPTY_FEED_VALID = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>House inquiries</title>
  <description>This feed contains new inquiries</description>
</channel></rss>
`;

const EMPTY_FEED_INVALID = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"></rss>
`;

type FakeRoute =
  | string
  | number
  | {
      body: BodyInit;
      contentType: string;
    };

function fakeFetch(routes: Record<string, FakeRoute>) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const match = Object.entries(routes)
      .sort(([a], [b]) => b.length - a.length)
      .find(([route]) => url.startsWith(route));
    if (!match) return new Response('not found', { status: 404 });
    const [, body] = match;
    if (typeof body === 'number') {
      return new Response('error', { status: body });
    }
    if (typeof body === 'object') {
      return new Response(body.body, {
        status: 200,
        headers: { 'content-type': body.contentType },
      });
    }
    return new Response(body, { status: 200 });
  }) as unknown as typeof fetch;
}

function spyGate(admission: Admission = { kind: 'go' }) {
  const admit = vi.fn(async () => admission);
  const observe = vi.fn();
  const gate: HostGate = {
    admit,
    observe,
    hosts: () => ({}),
    waited: () => ({}),
  };
  return { gate, admit, observe };
}

describe('isBrowserFallbackFutile', () => {
  it('is futile for destination mismatches and every gate decision', () => {
    expect(
      isBrowserFallbackFutile(
        new SourceFetchError('redirected to the homepage', {
          code: 'destination_mismatch',
        }),
      ),
    ).toBe(true);
    expect(
      isBrowserFallbackFutile(
        new RobotsDisallowedError(
          'disallowed by robots.txt for Policai/1.0',
          HTML_SOURCE.url,
        ),
      ),
    ).toBe(true);
    expect(
      isBrowserFallbackFutile(
        new DecidedBlockError(HTML_SOURCE.url, 'manual-source'),
      ),
    ).toBe(true);
    expect(
      isBrowserFallbackFutile(
        new SourceFetchError('wait budget spent', { code: 'gate_deferred' }),
      ),
    ).toBe(true);
  });

  it('leaves transport failures climbable in the browser', () => {
    expect(
      isBrowserFallbackFutile(
        new SourceFetchError(`HTTP 403 at ${HTML_SOURCE.url}`, {
          status: 403,
        }),
      ),
    ).toBe(false);
    expect(isBrowserFallbackFutile(new Error('socket closed'))).toBe(false);
    expect(isBrowserFallbackFutile(undefined)).toBe(false);
  });
});

describe('retrievedSourceFromFirecrawl', () => {
  it('replays the body under its requested and final URLs with normalised evidence', async () => {
    const retrieved = await retrievedSourceFromFirecrawl(
      '# New AI policy framework released',
      'https://www.example.gov.au/news/ai-policy-framework',
      'https://www.example.gov.au/news/canonical',
      () => NOW,
    );

    expect(retrieved.body).toBe('# New AI policy framework released');
    expect(retrieved.evidence.url).toBe(
      'https://www.example.gov.au/news/ai-policy-framework',
    );
    expect(retrieved.evidence.finalUrl).toBe(
      'https://www.example.gov.au/news/canonical',
    );
    expect(retrieved.evidence.contentType).toBe('text/plain');
    expect(retrieved.evidence.retrievedAt).toBe(NOW.toISOString());
  });

  it('keeps a declared HTML content type through the replay', async () => {
    const retrieved = await retrievedSourceFromFirecrawl(
      INDEX_HTML,
      HTML_SOURCE.url,
      HTML_SOURCE.url,
      () => NOW,
      'text/html; charset=utf-8',
    );

    expect(retrieved.evidence.contentType).toBe('text/html');
    expect(retrieved.evidence.finalUrl).toBe(HTML_SOURCE.url);
  });
});

describe('retrievalLadder index path', () => {
  it('retries an empty HTML index through the browser retriever', async () => {
    const { gate } = spyGate();
    const log = vi.fn();
    const browserFetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML });
    const ladder = retrievalLadder({
      source: HTML_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({ [HTML_SOURCE.url]: EMPTY_HTML }),
      browserFetchImpl,
      log,
    });

    const result = await ladder.index();

    expect(log).toHaveBeenCalledWith(
      '[collect] test-html: empty index, retrying with the browser retriever',
    );
    expect(browserFetchImpl).toHaveBeenCalledWith(
      HTML_SOURCE.url,
      expect.anything(),
    );
    expect(result.extracted?.itemCount).toBe(2);
  });

  it('keeps a valid empty feed without reaching for the browser', async () => {
    const { gate } = spyGate();
    const log = vi.fn();
    const browserFetchImpl = fakeFetch({});
    const ladder = retrievalLadder({
      source: RSS_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({
        [RSS_SOURCE.url]: {
          body: EMPTY_FEED_VALID,
          contentType: 'application/rss+xml',
        },
      }),
      browserFetchImpl,
      log,
    });

    const result = await ladder.index();

    expect(browserFetchImpl).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(result.extracted?.itemCount).toBe(0);
  });

  it('retries a malformed empty feed through the browser retriever', async () => {
    const { gate } = spyGate();
    const log = vi.fn();
    const browserFetchImpl = fakeFetch({ [RSS_SOURCE.url]: RSS_XML });
    const ladder = retrievalLadder({
      source: RSS_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({
        [RSS_SOURCE.url]: {
          body: EMPTY_FEED_INVALID,
          contentType: 'application/rss+xml',
        },
      }),
      browserFetchImpl,
      log,
    });

    const result = await ladder.index();

    expect(log).toHaveBeenCalledWith(
      '[collect] test-rss: empty index, retrying with the browser retriever',
    );
    expect(browserFetchImpl).toHaveBeenCalledWith(
      RSS_SOURCE.url,
      expect.anything(),
    );
    expect(result.extracted?.itemCount).toBe(1);
  });

  it('climbs to the browser when Firecrawl serves an empty index', async () => {
    const { gate } = spyGate();
    const log = vi.fn();
    scrapeWithFirecrawl.mockResolvedValue({
      ok: true,
      markdown: '',
      rawHtml: EMPTY_HTML,
      title: null,
      finalUrl: HTML_SOURCE.url,
    });
    const browserFetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML });
    const ladder = retrievalLadder({
      source: HTML_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({ [HTML_SOURCE.url]: EMPTY_HTML }),
      browserFetchImpl,
      log,
    });

    const result = await ladder.index();

    expect(log).toHaveBeenCalledWith(
      '[collect] test-html: empty index, retrying with the browser retriever',
    );
    expect(log).toHaveBeenCalledWith(
      '[collect] test-html: empty Firecrawl index, retrying with the browser retriever',
    );
    expect(browserFetchImpl).toHaveBeenCalledWith(
      HTML_SOURCE.url,
      expect.anything(),
    );
    expect(result.extracted?.itemCount).toBe(2);
  });

  it('takes a Firecrawl index with items without touching the browser', async () => {
    const { gate } = spyGate();
    const log = vi.fn();
    scrapeWithFirecrawl.mockResolvedValue({
      ok: true,
      markdown: '# News',
      rawHtml: INDEX_HTML,
      title: 'News',
      finalUrl: HTML_SOURCE.url,
    });
    const browserFetchImpl = fakeFetch({});
    const ladder = retrievalLadder({
      source: HTML_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({}),
      browserFetchImpl,
      log,
    });

    const result = await ladder.index();

    expect(scrapeWithFirecrawl).toHaveBeenCalledWith(HTML_SOURCE.url, {
      identity: 'declared',
      gate: expect.anything(),
    });
    expect(browserFetchImpl).not.toHaveBeenCalled();
    expect(result.extracted?.itemCount).toBe(2);
  });

  it('admits index retrievals with the wait budget policy', async () => {
    const { gate, admit } = spyGate();
    const log = vi.fn();
    const ladder = retrievalLadder({
      source: HTML_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML }),
      log,
    });

    await ladder.index();

    expect(admit).toHaveBeenCalledWith(expect.any(URL), 'wait');
  });

  it('rethrows an index gate refusal before any fetch', async () => {
    const { gate } = spyGate({
      kind: 'decided_block',
      sourceId: 'manual-source',
    });
    const log = vi.fn();
    const fetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML });
    const browserFetchImpl = fakeFetch({});
    const ladder = retrievalLadder({
      source: HTML_SOURCE,
      now: NOW,
      gate,
      fetchImpl,
      browserFetchImpl,
      log,
    });

    await expect(ladder.index()).rejects.toThrow(
      /decided refused by manual-source/,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(browserFetchImpl).not.toHaveBeenCalled();
    expect(scrapeWithFirecrawl).not.toHaveBeenCalled();
  });

  it('observes http and browser transports across the ladder', async () => {
    const { gate, observe } = spyGate();
    const log = vi.fn();
    const ladder = retrievalLadder({
      source: HTML_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({ [HTML_SOURCE.url]: EMPTY_HTML }),
      browserFetchImpl: fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML }),
      log,
    });

    await ladder.index();

    expect(observe).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({ status: 200, transport: 'http' }),
    );
    expect(observe).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({ status: 200, transport: 'browser' }),
    );
  });
});

describe('retrievalLadder page path', () => {
  it('reads a Firecrawl page from its main landmark, not the site chrome', async () => {
    // wa.gov.au: Firecrawl's main-content filter kept the theme banner and
    // the translate menu in its Markdown, and they became the summary.
    const chrome =
      'Personalise your viewing experience You can now switch between dark and light mode on WA.gov.au. Translate Content Language selection Language * English * Afrikaans * Albanian';
    const statement =
      'Four AI-enabled smoke detection cameras will watch South West forests this bushfire season.';
    const pageUrl = 'https://www.example.gov.au/news/ai-smoke-detection';
    scrapeWithFirecrawl.mockResolvedValue({
      ok: true,
      markdown: `${chrome}\n\n# AI smoke detection cameras\n\n${statement}`,
      rawHtml: `<html><body><header><p>${chrome}</p></header><main>\n<h1>AI smoke detection cameras</h1>\n<p>${statement}</p>\n</main></body></html>`,
      title: 'AI smoke detection cameras',
      finalUrl: pageUrl,
    });
    const ladder = retrievalLadder({
      source: { ...HTML_SOURCE, fetchStrategy: 'browser' },
      now: NOW,
      gate: spyGate().gate,
      fetchImpl: fakeFetch({}),
      browserFetchImpl: fakeFetch({}),
      log: vi.fn(),
    });

    const document = await extractRetrievedDocument(
      await ladder.page(pageUrl),
      pageUrl,
      'AI smoke detection cameras',
    );

    expect(document.text).toBe(`AI smoke detection cameras ${statement}`);
  });

  it('admits candidate pages with the gate default budget policy', async () => {
    const { gate, admit } = spyGate();
    const log = vi.fn();
    const pageUrl = 'https://www.example.gov.au/news/ai-policy-framework';
    const ladder = retrievalLadder({
      source: HTML_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({
        [pageUrl]:
          '<html><body><main><h1>New AI policy framework released</h1></main></body></html>',
      }),
      log,
    });

    const page = await ladder.page(pageUrl);

    expect(page.evidence.url).toBe(pageUrl);
    expect(admit).toHaveBeenCalledWith(expect.any(URL));
  });

  it('rethrows a page gate refusal instead of climbing to the browser', async () => {
    const { gate } = spyGate({
      kind: 'refused',
      cls: 'rate_limited',
      detail: 'www.example.gov.au is backing off',
    });
    const log = vi.fn();
    const browserFetchImpl = fakeFetch({});
    const ladder = retrievalLadder({
      source: HTML_SOURCE,
      now: NOW,
      gate,
      fetchImpl: fakeFetch({}),
      browserFetchImpl,
      log,
    });

    await expect(ladder.page(HTML_SOURCE.url)).rejects.toThrow(
      'www.example.gov.au is backing off',
    );
    expect(browserFetchImpl).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});