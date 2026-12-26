/* @vitest-environment node */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frlAiInstrumentSearch } from '@/lib/legislation/frl-search';
import { buildPolicy, buildTimelineEvent } from '@/test/factories';
import { WATCH_SOURCES, type WatchSource } from './sources';
import { CLEF_PROMPT_VERSION } from './clef-classify';
import { retrieveSource } from './fetch';

// vi.mock is hoisted above every import, including plain top-level const
// declarations in this file, so the mock fn must come from vi.hoisted().
// Every test gets a resolved default of ok:false so unrelated
// browser-fallback tests keep exercising Playwright without needing to know
// Firecrawl exists; tests about Firecrawl routing override this per-case.
const { scrapeWithFirecrawl } = vi.hoisted(() => ({
  scrapeWithFirecrawl: vi.fn(),
}));
vi.mock('./firecrawl', () => ({ scrapeWithFirecrawl }));

vi.mock('./sources', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sources')>();
  const { withFixtureIdentityException } = await import('@/test/identity-exception');
  return { ...actual, WATCH_SOURCES: withFixtureIdentityException(actual.WATCH_SOURCES) };
});

import {
  collect as collectThroughGate,
  collectionRunFailed,
  emptyWatchState,
  qualifiesForReview,
} from './collect';
import type { CollectOptions, SeenCandidate, SourceSnapshot, WatchState } from './collect';
import { createHostGate, DEFAULT_MIN_GAP_MS, hostOf, MAX_WAIT_MS, type HostGate } from './host-gate';
import { buildOpenHostGate, buildRecordingHostGate } from '@/test/factories';

const collect = (options: Omit<CollectOptions, 'hostGate'> & { hostGate?: HostGate }) =>
  collectThroughGate({ hostGate: buildOpenHostGate(), ...options });
import type { SourceReview } from '@/types';
import { MACHINE_CONFIDENCE_CAP, type Classification } from './classify';
import type { RelevanceScorer } from './clef-classify';
import { validateCollectionMeta, validateSourceReviews, validateWatchState } from '../validate-data';

beforeEach(() => {
  scrapeWithFirecrawl.mockReset();
  scrapeWithFirecrawl.mockResolvedValue({
    ok: false,
    reason: 'unavailable',
    detail: 'not mocked for this test',
  });
});

describe('collection CLI failure policy', () => {
  it('fails targeted diagnostics when any source error is reported', () => {
    expect(collectionRunFailed('degraded', ['candidate failed'], true)).toBe(
      true,
    );
    expect(collectionRunFailed('healthy', [], true)).toBe(false);
  });

  it('fails global runs only when coverage health is failed', () => {
    expect(collectionRunFailed('failed', [], false)).toBe(true);
    expect(collectionRunFailed('degraded', ['one source failed'], false)).toBe(
      false,
    );
  });
});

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

const DOCUMENT_SOURCE: WatchSource = {
  id: 'test-document',
  bodyId: 'test-body',
  name: 'Test AI governance policy',
  jurisdiction: 'federal',
  category: 'government',
  url: 'https://www.example.gov.au/policy/ai-governance',
  kind: 'document',
  schedule: 'weekly',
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

const RSS_XML = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <item>
    <title>Consultation opens on AI assurance guidance</title>
    <link>https://www.example.gov.au/media/ai-assurance-consultation</link>
    <pubDate>Thu, 09 Jul 2026 01:00:00 GMT</pubDate>
  </item>
</channel></rss>
`;

type FakeRoute =
  | string
  | number
  | {
      body: BodyInit;
      contentType: string;
    };

const AI_PDF_STREAM = 'BT /F1 12 Tf 10 50 Td (AI guidance text) Tj ET';
const AI_PDF = {
  body: [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${AI_PDF_STREAM.length} >>\nstream\n${AI_PDF_STREAM}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    'trailer << /Root 1 0 R >>',
    '%%EOF',
  ].join('\n'),
  contentType: 'application/pdf',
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

describe('collect host gate state', () => {
  it('reads host records from the state, hands them to the gate and writes the gate back', async () => {
    const host = hostOf(new URL(HTML_SOURCE.url));
    const state: WatchState = {
      ...emptyWatchState(),
      hosts: {
        [host]: {
          seenAt: '2026-07-09T00:00:00.000Z',
          robots: {
            fetchedAt: '2026-07-09T23:00:00.000Z',
            status: 'parsed',
            allow: [],
            disallow: ['/never'],
            crawlDelaySec: null,
            sitemaps: [],
          },
          backoffUntil: null,
          backoffStatus: null,
          backoffCount: 0,
          robotsUnreachableRuns: 0,
        },
      },
    };
    const robotsCalls: string[] = [];
    const hostGate = createHostGate({
      hosts: state.hosts,
      refused: new Map(),
      fetchRobots: async (origin) => {
        robotsCalls.push(origin);
        return { status: 404, body: '' };
      },
      now: () => Date.parse('2026-07-10T00:00:00.000Z'),
      sleep: async () => {},
    });
    const log: string[] = [];
    const result = await collect({
      sources: [HTML_SOURCE],
      state,
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [HTML_SOURCE.url]: INDEX_HTML,
        'https://www.example.gov.au/news/': '<html><body><h1>New AI policy framework released</h1></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      hostGate,
      logger: (message) => log.push(message),
    });
    expect(result.errors).toEqual([]);
    expect(result.state.hosts[host]).toMatchObject({
      robots: { disallow: ['/never'], status: 'parsed' },
    });
    expect(robotsCalls).toEqual([]);
    expect(state.hosts[host]?.seenAt).toBe('2026-07-09T00:00:00.000Z');
    expect(log).toContainEqual(expect.stringMatching(/^\[collect\] host gate: waited \d+ ms across 1 host/));
  });

  it('loads a state written before host records existed', async () => {
    const legacy = emptyWatchState() as Partial<WatchState>;
    delete legacy.hosts;
    const result = await collect({
      sources: [HTML_SOURCE],
      state: legacy as WatchState,
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });
    expect(result.errors).toEqual([]);
    expect(result.state.hosts).toBeDefined();
  });
});

describe('collect routes every transport through the host gate', () => {
  const robotsGate = (body: string) =>
    createHostGate({
      hosts: {},
      refused: new Map(),
      fetchRobots: async () => ({ status: 200, body }),
      now: Date.now,
      sleep: async () => {},
    });

  it('fails a source whose URL robots.txt disallows without requesting it', async () => {
    const fetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML });
    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      hostGate: robotsGate('User-agent: *\nDisallow: /news'),
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      failureClass: 'robots_disallowed',
      failedUrl: HTML_SOURCE.url,
      error: expect.stringContaining('disallowed by robots.txt'),
    });
    expect(result.meta.collector.health).toBe('failed');
  });

  it('defers the rest of a host after one browser 403: not requested, still pending, no attempt spent', async () => {
    const browserFetchImpl = fakeFetch({
      [HTML_SOURCE.url]: `<html><body><main><ul class="news-list">
        <li><a href="/news/ai-one">AI policy one</a></li>
        <li><a href="/news/ai-two">AI policy two</a></li>
      </ul></main></body></html>`,
      'https://www.example.gov.au/news/': 403,
    });
    const result = await collect({
      sources: [{ ...HTML_SOURCE, fetchStrategy: 'browser' }],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({}),
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      hostGate: robotsGate(''),
    });
    const requested = vi.mocked(browserFetchImpl).mock.calls.map(([input]) => String(input));
    expect(requested).toEqual([HTML_SOURCE.url, 'https://www.example.gov.au/news/ai-one']);
    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      failureClass: 'identity_refused',
      failedUrl: 'https://www.example.gov.au/news/ai-one',
      error: 'test-html: 1 candidate retrieval failure',
    });
    expect(result.state.seen['https://www.example.gov.au/news/ai-one']).toMatchObject({ status: 'failed', attempts: 1 });
    expect(result.state.seen['https://www.example.gov.au/news/ai-two']).toMatchObject({
      status: 'pending',
      attempts: 0,
      lastError: expect.stringContaining('refused the headless browser with a 403 earlier this run'),
    });
    expect(result.state.seen['https://www.example.gov.au/news/ai-two']?.lastError).not.toMatch(/\bHTTP 403\b/);

    const recovered = fakeFetch({
      [HTML_SOURCE.url]: INDEX_HTML,
      'https://www.example.gov.au/news/': '<html><body><h1>AI policy two</h1><p>AI governance guidance.</p></body></html>',
    });
    const nextDay = await collect({
      sources: [{ ...HTML_SOURCE, fetchStrategy: 'browser' }],
      state: result.state,
      existingDevelopments: result.developments,
      fetchImpl: fakeFetch({}),
      browserFetchImpl: recovered,
      now: () => new Date('2026-07-11T00:00:00.000Z'),
      hostGate: robotsGate(''),
    });
    expect(nextDay.state.seen['https://www.example.gov.au/news/ai-two']).toMatchObject({ status: 'processed', attempts: 1 });
    expect(nextDay.developments.map((d) => d.url)).toContain('https://www.example.gov.au/news/ai-two');
  });

  it('a hostile Crawl-delay cannot push candidates past the wait budget; a due index still waits and is fetched', async () => {
    let clock = Date.parse('2026-07-10T00:00:00.000Z');
    const budgetMs = 60_000;
    const gate = createHostGate({
      hosts: {},
      refused: new Map(),
      fetchRobots: async () => ({ status: 200, body: 'User-agent: *\nCrawl-delay: 30' }),
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      waitBudgetMs: budgetMs,
    });
    const items = Array.from({ length: 5 }, (_, i) => `<li><a href="/news/ai-${i}">AI policy ${i}</a></li>`).join('');
    const fetchImpl = fakeFetch({
      [HTML_SOURCE.url]: `<html><body><main><ul class="news-list">${items}</ul></main></body></html>`,
      'https://www.example.gov.au/news/': '<html><body><h1>AI policy</h1><p>AI governance guidance.</p></body></html>',
    });
    const startedAt = clock;
    const second = { ...HTML_SOURCE, id: 'test-html-2', url: 'https://www.example.gov.au/news?page=2' };
    const result = await collect({
      sources: [HTML_SOURCE, second],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date(startedAt),
      hostGate: gate,
    });
    const minGapWaits = 3 * DEFAULT_MIN_GAP_MS;
    expect(clock - startedAt).toBeLessThanOrEqual(budgetMs + MAX_WAIT_MS + minGapWaits);
    expect(vi.mocked(fetchImpl).mock.calls.filter(([input]) => String(input) === second.url)).toHaveLength(1);
    const seen = Object.values(result.state.seen);
    expect(seen.filter((entry) => entry.status === 'processed')).toHaveLength(2);
    const deferred = seen.filter((entry) => entry.status === 'pending');
    expect(deferred).toHaveLength(3);
    for (const entry of deferred) expect(entry.attempts).toBe(0);
    expect(seen.filter((entry) => entry.status === 'failed')).toEqual([]);
    expect(result.meta.collector.sourceResults.map((row) => [row.sourceId, row.status, row.failureClass])).toEqual([
      ['test-html', 'success', undefined],
      ['test-html-2', 'success', undefined],
    ]);
    expect(result.meta.collector.health).toBe('healthy');
    expect(validateCollectionMeta(result.meta).errors).toEqual([]);
    expect(result.state.lastCheckedBySource[second.id]).toBe(new Date(startedAt).toISOString());
  });

  it('hands the gate to the browser retriever and to Firecrawl', async () => {
    const browserSource: WatchSource = { ...HTML_SOURCE, id: 'test-browser', fetchStrategy: 'browser' };
    const browserFetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML });
    const { gate, admitted } = buildRecordingHostGate();
    scrapeWithFirecrawl.mockResolvedValue({ ok: false, reason: 'unavailable', detail: 'down' });
    await collect({
      sources: [browserSource],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({}),
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      hostGate: gate,
    });
    expect(admitted).toEqual([
      HTML_SOURCE.url,
      'https://www.example.gov.au/news/ai-policy-framework',
      'https://www.example.gov.au/news/seen-before',
    ]);
    expect(scrapeWithFirecrawl).toHaveBeenCalledWith(
      'https://www.example.gov.au/news/ai-policy-framework',
      { identity: 'declared', gate },
    );
  });

  it('does not fall back to the browser after a gate refusal on the plain path', async () => {
    const browserFetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML });
    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [HTML_SOURCE.url]: 500 }),
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      hostGate: robotsGate('User-agent: *\nDisallow: /news'),
    });
    expect(browserFetchImpl).not.toHaveBeenCalled();
    expect(result.meta.collector.sourceResults[0]).toMatchObject({ failureClass: 'robots_disallowed' });
  });
});

describe('a robots.txt the gate cannot read never makes a run worse', () => {
  const ROBOTS_OUTCOMES: Array<[label: string, response: { status: number; body: string } | null]> = [
    ['a reset, stall, oversize body, redirect loop or https-to-http redirect', null],
    ['an HTTP 503', { status: 503, body: '' }],
    ['an HTTP 500', { status: 500, body: '' }],
    ['a WAF challenge page', { status: 200, body: '<html><script>window.awsWafIntegration=1</script></html>' }],
    ['an octet-stream body', { status: 200, body: '%PDF-1.7' }],
  ];
  const gateWith = (response: { status: number; body: string } | null) =>
    createHostGate({
      hosts: {},
      refused: new Map(),
      fetchRobots: async () => response,
      now: Date.now,
      sleep: async () => {},
    });
  const ARTICLE = '<html><body><h1>New AI policy framework released</h1><p>AI governance.</p></body></html>';

  it.each(ROBOTS_OUTCOMES)('after %s a browser-strategy source is fetched through the browser and succeeds', async (_label, response) => {
    const browserFetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML, 'https://www.example.gov.au/news/': ARTICLE });
    const result = await collect({
      sources: [{ ...HTML_SOURCE, fetchStrategy: 'browser' }],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({}),
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      hostGate: gateWith(response),
    });
    expect(result.errors).toEqual([]);
    expect(result.meta.collector.sourceResults[0]).toMatchObject({ status: 'success', itemCount: 2 });
    expect(result.meta.collector.health).toBe('healthy');
    expect(result.developments.map((d) => d.url).sort()).toEqual([
      'https://www.example.gov.au/news/ai-policy-framework',
      'https://www.example.gov.au/news/seen-before',
    ]);
  });

  it.each(ROBOTS_OUTCOMES)('after %s a plain source blocked over HTTP still recovers through the browser fallback', async (_label, response) => {
    const browserFetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML, 'https://www.example.gov.au/news/': ARTICLE });
    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [HTML_SOURCE.url]: 403 }),
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      hostGate: gateWith(response),
    });
    expect(browserFetchImpl).toHaveBeenCalledWith(HTML_SOURCE.url, expect.anything());
    expect(result.errors).toEqual([]);
    expect(result.meta.collector.sourceResults[0]).toMatchObject({ status: 'success', itemCount: 2 });
    expect(result.state.hosts[hostOf(new URL(HTML_SOURCE.url))]?.robots?.status).toBe(
      response === null || response.status >= 500 ? 'unreachable' : 'parsed',
    );
  });

  it('still honours a Disallow that robots.txt states', async () => {
    const fetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML });
    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      browserFetchImpl: fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      hostGate: gateWith({ status: 200, body: 'User-agent: *\nDisallow: /news' }),
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.meta.collector.sourceResults[0]).toMatchObject({ status: 'error', failureClass: 'robots_disallowed' });
  });
});

describe('robots unverified report', () => {
  it('names a never-read host in the run log and meta from its 3rd consecutive unreachable run', async () => {
    const host = hostOf(new URL(HTML_SOURCE.url));
    const ARTICLE = '<html><body><h1>New AI policy framework released</h1><p>AI governance.</p></body></html>';
    let state = emptyWatchState();
    const reports: Array<{ lines: string[]; robotsUnverified: unknown }> = [];
    for (let day = 0; day < 3; day++) {
      const lines: string[] = [];
      const result = await collect({
        sources: [HTML_SOURCE],
        state,
        existingDevelopments: [],
        fetchImpl: fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML, 'https://www.example.gov.au/news/': ARTICLE }),
        now: () => new Date(Date.UTC(2026, 6, 10 + day)),
        hostGate: createHostGate({
          hosts: state.hosts,
          refused: new Map(),
          fetchRobots: async () => null,
          now: Date.now,
          sleep: async () => {},
        }),
        logger: (line) => lines.push(line),
      });
      expect(result.meta.collector.health).toBe('healthy');
      expect(validateCollectionMeta(result.meta).errors).toEqual([]);
      state = result.state;
      reports.push({
        lines: lines.filter((line) => line.startsWith('[collect] robots unverified')),
        robotsUnverified: result.meta.collector.robotsUnverified,
      });
    }
    expect(reports).toEqual([
      { lines: [], robotsUnverified: undefined },
      { lines: [], robotsUnverified: undefined },
      { lines: [`[collect] robots unverified: ${host}`], robotsUnverified: [host] },
    ]);
  });
});

describe('collect', () => {
  it('starts each source with a fresh browser', async () => {
    const events: string[] = [];
    const pages = fakeFetch({
      'https://www.example.gov.au/news': INDEX_HTML,
      'https://www.example.gov.au/rss': RSS_XML,
    });
    const browserFetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      events.push(`browser ${String(input)}`);
      return pages(input, init);
    }) as unknown as typeof fetch;

    await collect({
      sources: [
        { ...HTML_SOURCE, fetchStrategy: 'browser' },
        { ...RSS_SOURCE, fetchStrategy: 'browser' },
      ],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({}),
      browserFetchImpl,
      recycleBrowser: async () => {
        events.push('recycle');
      },
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    const sourceStarts = events.flatMap((event, index) =>
      event === `browser ${HTML_SOURCE.url}` || event === `browser ${RSS_SOURCE.url}` ? [index] : [],
    );
    expect(sourceStarts).toHaveLength(2);
    for (const start of sourceStarts) expect(events[start - 1]).toBe('recycle');
  });

  it('detects new items, skips seen URLs, and updates state', async () => {
    const state = emptyWatchState();
    state.seen['https://www.example.gov.au/news/seen-before'] = {
      firstSeenAt: '2026-06-01T00:00:00.000Z',
      sourceId: 'test-html',
    };

    const result = await collect({
      sources: [HTML_SOURCE, RSS_SOURCE],
      state,
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/news/ai-policy-framework':
          '<html><body><h1>New AI policy framework released</h1></body></html>',
        'https://www.example.gov.au/news': INDEX_HTML,
        'https://www.example.gov.au/rss': RSS_XML,
        'https://www.example.gov.au/media/ai-assurance-consultation':
          '<html><body><h1>Consultation on AI assurance</h1></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    const urls = result.developments.map((d) => d.url).sort();
    expect(urls).toEqual([
      'https://www.example.gov.au/media/ai-assurance-consultation',
      'https://www.example.gov.au/news/ai-policy-framework',
    ]);

    // publishedAt from feed/date hints
    const rssItem = result.developments.find((d) => d.sourceId === 'test-rss');
    expect(rssItem?.publishedAt).toBe('2026-07-09');
    expect(rssItem?.classification).toBe('heuristic');
    expect(rssItem?.status).toBe('detected');

    // state updated for both new URLs, seen URL untouched
    expect(
      result.state.seen['https://www.example.gov.au/news/ai-policy-framework'],
    ).toBeTruthy();
    expect(Object.keys(result.state.seen)).toHaveLength(3);

    // meta updated
    expect(result.meta.lastCollectedAt).toBe('2026-07-10T00:00:00.000Z');
    expect(result.meta.collector.lastRunSources).toEqual([
      'test-html',
      'test-rss',
    ]);
    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      itemCount: 2,
      candidateCount: 2,
    });
    expect(result.meta.collector.automaticSourceCount).toBe(182);
    expect(result.meta.collector.manualSourceCount).toBe(36);
    expect(result.errors).toEqual([]);
  });

  it('judges title-blind feed items by AI mentions in the fetched body', async () => {
    const HANSARD_SOURCE: WatchSource = {
      id: 'test-hansard',
      bodyId: 'test-body',
      name: 'Test Hansard',
      jurisdiction: 'federal',
      category: 'government',
      url: 'https://parlinfo.aph.gov.au/feed',
      kind: 'rss',
      schedule: 'daily',
      enabled: true,
      automation: 'automatic',
      bodyRelevance: { titlePattern: /^BILLS : /, minAiMentions: 10 },
    };
    const item = (id: string, title: string) =>
      `<item><title>${title}</title><link>https://parlinfo.aph.gov.au/debate/${id}</link><pubDate>Thu, 09 Jul 2026 01:00:00 GMT</pubDate></item>`;
    const page = (title: string, mentions: number) =>
      `<html><body><main><h1>${title}</h1><p>Mr SPEAKER: ${'Artificial intelligence changes creative work. '.repeat(mentions)}Other remarks.</p></main></body></html>`;

    const result = await collect({
      sources: [HANSARD_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://parlinfo.aph.gov.au/feed': {
          contentType: 'application/rss+xml',
          body: `<?xml version="1.0"?><rss version="2.0"><channel>
            ${item('copyright', 'BILLS : Copyright Amendment Bill 2026 : Second Reading')}
            ${item('levy', 'BILLS : Student Levy Bill 2026 : Second Reading')}
            ${item('petition', 'PETITIONS : Road safety')}
          </channel></rss>`,
        },
        'https://parlinfo.aph.gov.au/debate/copyright': page('Copyright Amendment Bill 2026', 12),
        'https://parlinfo.aph.gov.au/debate/levy': page('Student Levy Bill 2026', 2),
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors).toEqual([]);
    expect(result.developments.map((d) => d.url)).toEqual([
      'https://parlinfo.aph.gov.au/debate/copyright',
    ]);
    const [development] = result.developments;
    expect(development.classification).toBe('heuristic');
    expect(development.relevanceScore).toBeLessThanOrEqual(MACHINE_CONFIDENCE_CAP);
    expect(development.summary).toBe(
      '12 explicit AI mentions in the debate text for "Copyright Amendment Bill 2026".',
    );
    expect(result.state.seen['https://parlinfo.aph.gov.au/debate/levy']?.status).toBe('dismissed');
    expect(result.state.seen['https://parlinfo.aph.gov.au/debate/petition']).toBeUndefined();
  });

  function collectRegisterSearch(scoreRelevance?: RelevanceScorer, logger?: (message: string) => void) {
    const REGISTER_SOURCE: WatchSource = {
      id: 'test-frl-search',
      bodyId: 'test-body',
      name: 'Test register search',
      jurisdiction: 'federal',
      category: 'government',
      url: frlAiInstrumentSearch(),
      kind: 'frl-search',
      schedule: 'daily',
      enabled: true,
      automation: 'automatic',
    };
    const page = (title: string) =>
      `<html><head><title>${title} - Federal Register of Legislation</title></head><body><h1>Federal Register of Legislation</h1><main><p>Published 1 January 2020.</p></main></body></html>`;
    const tracked = buildPolicy({
      id: 'asic-ai-trading-rules',
      sourceUrl: 'https://asic.gov.au/news/ai-trading-rules',
      legislative: {
        kind: 'instrument',
        ref: { register: 'frl', titleId: 'F2026L01223' },
        issuerBodyId: 'asic',
        enablingAct: 'Corporations Act 2001, s 798G(1)',
        events: [],
      },
    });

    return collect({
      sources: [REGISTER_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      trackedPolicies: [tracked],
      fetchImpl: fakeFetch({
        [REGISTER_SOURCE.url]: {
          contentType: 'application/json',
          body: readFileSync(join(__dirname, '../legislation/__fixtures__/frl/search-ai-instruments.json'), 'utf8'),
        },
        'https://www.legislation.gov.au/F2026L01224/asmade/details': page('ASIC Market Integrity Rules (Futures Markets) Amendment Instrument 2026/575'),
        'https://www.legislation.gov.au/F2026L01223/asmade/details': page('ASIC Market Integrity Rules (Securities Markets) Amendment Instrument 2026/574'),
      }),
      now: () => new Date('2026-09-18T00:00:00.000Z'),
      scoreRelevance,
      logger,
    });
  }

  it('turns Federal Register full-text matches into developments for review', async () => {
    const result = await collectRegisterSearch();

    expect(result.errors).toEqual([]);
    expect(result.developments.map((d) => [d.url, d.title, d.publishedAt])).toEqual([
      [
        'https://www.legislation.gov.au/F2026L01224/asmade/details',
        'ASIC Market Integrity Rules (Futures Markets) Amendment Instrument 2026/575',
        '2026-09-17',
      ],
    ]);
    expect(result.developments[0].summary).toContain('matched this instrument as made (relevance 25.7)');
    expect(result.developments[0].relevanceScore).toBeLessThanOrEqual(MACHINE_CONFIDENCE_CAP);
    expect(result.state.seen['https://www.legislation.gov.au/F2026L01187/asmade/details']).toBeUndefined();
  });

  it('lets the model dismiss a register search hit and logs its score', async () => {
    const logs: string[] = [];
    const result = await collectRegisterSearch(
      vi.fn<RelevanceScorer>(async (items) => new Map(items.map((item) => [item.id, 0.12]))),
      (message) => logs.push(message),
    );

    expect(result.developments).toEqual([]);
    expect(result.state.seen['https://www.legislation.gov.au/F2026L01224/asmade/details']).toMatchObject({
      status: 'dismissed',
    });
    expect(logs).toContainEqual(
      '[collect] test-frl-search: model score 0.12 for "ASIC Market Integrity Rules (Futures Markets) Amendment Instrument 2026/575"',
    );
  });

  it('suppresses same-month alternate government release URLs by headline', async () => {
    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [
        {
          id: 'dev-original-consumer-safety-release',
          title: 'Government sets whole-of-government AI consumer safety priorities',
          url: 'https://www.example.gov.au/ministers/original/ai-consumer-safety-priorities',
          sourceId: 'minister-original',
          sourceName: 'Original minister',
          jurisdiction: 'federal',
          publishedAt: '2026-07-20',
          publishedAtPrecision: 'day',
          detectedAt: '2026-07-20T00:00:00.000Z',
          relevanceScore: 1,
          classification: 'curated',
          assessment: {
            method: 'editorial',
            assessedAt: '2026-07-20T00:00:00.000Z',
            promptVersion: 'editorial-review-v1',
          },
          verification: {
            status: 'verified',
            source: {
              url: 'https://www.example.gov.au/ministers/original/ai-consumer-safety-priorities',
            },
          },
          status: 'promoted',
        },
      ],
      fetchImpl: fakeFetch({
        [HTML_SOURCE.url]: `
          <html><body><main><ul class="news-list"><li>
            <a href="/minister/alternate/ai-consumer-safety-priorities">AI consumer safety priorities | Another minister</a>
          </li></ul></main></body></html>
        `,
      }),
      now: () => new Date('2026-07-20T12:00:00.000Z'),
    });

    expect(result.developments).toEqual([]);
    expect(result.reviewCandidates).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('does not fingerprint document attachments while retrieving a discovery index', async () => {
    const attachmentLinks = Array.from(
      { length: 9 },
      (_, index) =>
        `<li><a href="/files/attachment-${index + 1}.pdf">Annual report attachment ${index + 1}</a></li>`,
    ).join('');
    const fetchImpl = fakeFetch({
      [HTML_SOURCE.url]: `<html><body><main><ul class="publication-list">${attachmentLinks}</ul></main></body></html>`,
    });

    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
    expect(result.errors).toEqual([]);
  });

  it('tolerates per-source failures and reports them', async () => {
    const result = await collect({
      sources: [HTML_SOURCE, RSS_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/news': 403,
        'https://www.example.gov.au/rss': RSS_XML,
        'https://www.example.gov.au/media/ai-assurance-consultation':
          '<html><body>Official AI assurance consultation details.</body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('test-html');
    expect(result.developments).toHaveLength(1);
    expect(result.meta.collector.lastRunErrors).toHaveLength(1);
    expect(result.meta.collector.health).toBe('failed');
    expect(result.meta.lastHealthyAt).toBeNull();
  });

  it('treats an index redirect to the site homepage as failed coverage', async () => {
    const homepage = 'https://www.example.gov.au/';
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === HTML_SOURCE.url) {
        return new Response(null, {
          status: 302,
          headers: { location: homepage },
        });
      }
      return new Response(
        '<main><ul><li><a href="/news/ai-policy">AI policy update</a></li></ul></main>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      );
    }) as unknown as typeof fetch;

    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors[0]).toContain('site homepage');
    expect(result.meta.collector.sourceResults[0].status).toBe('error');
  });

  it('skips weekly sources checked recently', async () => {
    const weekly: WatchSource = { ...HTML_SOURCE, schedule: 'weekly' };
    const state = emptyWatchState();
    state.lastCheckedBySource[weekly.id] = '2026-07-08T00:00:00.000Z';

    const fetchImpl = fakeFetch({});
    const result = await collect({
      sources: [weekly],
      state,
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.developments).toEqual([]);
  });

  it('forces an explicitly targeted source regardless of schedule', async () => {
    const weekly: WatchSource = { ...HTML_SOURCE, schedule: 'weekly' };
    const state = emptyWatchState();
    state.lastCheckedBySource[weekly.id] = '2026-07-09T00:00:00.000Z';
    const fetchImpl = fakeFetch({
      [weekly.url]: INDEX_HTML,
      'https://www.example.gov.au/news/ai-policy-framework':
        '<html><body><h1>New AI policy framework released</h1></body></html>',
      'https://www.example.gov.au/news/seen-before':
        '<html><body><h1>Existing AI governance standard update</h1></body></html>',
    });

    const result = await collect({
      sources: [weekly],
      state,
      existingDevelopments: [],
      force: true,
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(fetchImpl).toHaveBeenCalled();
    expect(result.meta.collector.dueSourceCount).toBe(1);
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
  });

  it('never returns policy writes and stages high-confidence items for review', async () => {
    const result = await collect({
      sources: [RSS_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/rss': RSS_XML,
        'https://www.example.gov.au/media/ai-assurance-consultation':
          '<html><body>Official AI assurance consultation details.</body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      minScoreForReview: 0.5,
    });

    expect(result.reviewCandidates).toHaveLength(1);
    expect(result.reviewCandidates[0]).toMatchObject({
      sourceUrl: 'https://www.example.gov.au/media/ai-assurance-consultation',
      status: 'pending_review',
      createdBy: 'collector',
    });
    // The result shape has no policies key at all — the registry is curated only.
    expect('policies' in result).toBe(false);
  });

  it('does not rediscover canonical or staged source URL variants', async () => {
    const trackedUrl =
      'https://www.example.gov.au/media/ai-assurance-consultation';
    const state = emptyWatchState();
    state.seen[trackedUrl] = {
      firstSeenAt: '2026-07-09T00:00:00.000Z',
      sourceId: RSS_SOURCE.id,
      status: 'pending',
      candidate: {
        title: 'Consultation on AI assurance',
        url: trackedUrl,
        text: 'AI assurance consultation',
      },
    };

    const result = await collect({
      sources: [RSS_SOURCE],
      state,
      existingDevelopments: [],
      trackedUrls: [`${trackedUrl}/?utm_source=mail#summary`],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/rss': RSS_XML,
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.developments).toEqual([]);
    expect(result.reviewCandidates).toEqual([]);
    expect(result.state.seen[trackedUrl].status).toBe('dismissed');
  });

  it('keeps a candidate pending when its source page cannot be retrieved', async () => {
    const url =
      'https://www.example.gov.au/media/ai-assurance-consultation';
    const result = await collect({
      sources: [RSS_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/rss': RSS_XML,
        [url]: 503,
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.developments).toEqual([]);
    expect(result.reviewCandidates).toEqual([]);
    expect(result.state.seen[url]).toMatchObject({
      status: 'pending',
      attempts: 1,
    });
    expect(result.state.seen[url].lastError).toContain('HTTP 503');
    expect(result.meta.collector.health).toBe('failed');
  });

  it('does not count candidates outside the official-source allow-list as healthy coverage', async () => {
    const externalUrl = 'https://example.com/news/ai-policy-framework';
    const fetchImpl = fakeFetch({
      [HTML_SOURCE.url]: `<html><body><main><ul class="news-list"><li><a href="${externalUrl}">New AI policy framework released</a></li></ul></main></body></html>`,
    });

    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.developments).toEqual([]);
    expect(result.state.seen).toEqual({});
    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      itemCount: 0,
      candidateCount: 0,
    });
    expect(result.errors[0]).toContain(
      'Source returned no usable index or feed items',
    );
  });

  it('makes permanent retrieval failures terminal instead of retrying forever', async () => {
    const url =
      'https://www.example.gov.au/media/ai-assurance-consultation';
    const result = await collect({
      sources: [RSS_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/rss': RSS_XML,
        [url]: 404,
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.state.seen[url]).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: `HTTP 404 at ${url}`,
    });
  });

  it('stops retrying transient candidate failures after five attempts', async () => {
    const url =
      'https://www.example.gov.au/news/persistently-unavailable-ai-policy';
    const state = emptyWatchState();
    state.seen[url] = {
      firstSeenAt: '2026-07-01T00:00:00.000Z',
      sourceId: HTML_SOURCE.id,
      status: 'pending',
      attempts: 4,
      candidate: {
        title: 'Persistently unavailable AI policy',
        url,
        text: 'AI policy',
      },
    };

    const result = await collect({
      sources: [HTML_SOURCE],
      state,
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [HTML_SOURCE.url]: 503,
        [url]: 503,
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.state.seen[url]).toMatchObject({
      status: 'failed',
      attempts: 5,
      lastError: `HTTP 503 at ${url}`,
    });
  });

  it('retries pending candidates even when the due source index fails', async () => {
    const pendingUrl =
      'https://www.example.gov.au/news/recovered-ai-policy';
    const state = emptyWatchState();
    state.seen[pendingUrl] = {
      firstSeenAt: '2026-07-09T00:00:00.000Z',
      sourceId: HTML_SOURCE.id,
      status: 'pending',
      attempts: 1,
      candidate: {
        title: 'Recovered AI policy',
        url: pendingUrl,
        text: 'AI policy',
      },
    };

    const result = await collect({
      sources: [HTML_SOURCE],
      state,
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [HTML_SOURCE.url]: 503,
        [pendingUrl]:
          '<html><body><h1>Recovered AI policy guidance</h1></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.developments.map((item) => item.url)).toContain(pendingUrl);
    expect(result.state.seen[pendingUrl].status).toBe('processed');
    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      coverageEligible: true,
    });
    expect(result.meta.collector.health).toBe('failed');
  });

  it('excludes pending-only retries from due-source coverage', async () => {
    const weeklySource: WatchSource = {
      ...HTML_SOURCE,
      schedule: 'weekly',
    };
    const pendingUrl =
      'https://www.example.gov.au/news/pending-weekly-ai-policy';
    const state = emptyWatchState();
    state.lastCheckedBySource[weeklySource.id] =
      '2026-07-09T00:00:00.000Z';
    state.seen[pendingUrl] = {
      firstSeenAt: '2026-07-09T00:00:00.000Z',
      sourceId: weeklySource.id,
      status: 'pending',
      candidate: {
        title: 'Pending weekly AI policy',
        url: pendingUrl,
        text: 'AI policy',
      },
    };
    const fetchImpl = fakeFetch({
      [pendingUrl]:
        '<html><body><h1>Pending weekly AI policy</h1></body></html>',
    });

    const result = await collect({
      sources: [weeklySource],
      state,
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(fetchImpl).not.toHaveBeenCalledWith(
      weeklySource.url,
      expect.anything(),
    );
    expect(result.meta.collector).toMatchObject({
      dueSourceCount: 0,
      successfulSourceCount: 0,
      failedSourceCount: 0,
      successRate: 1,
    });
    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'success',
      coverageEligible: false,
    });
  });

  it('does not substitute detection time for a missing source date', async () => {
    const undatedRss = `<?xml version="1.0"?>
      <rss version="2.0"><channel><item>
        <title>AI governance policy published</title>
        <link>https://www.example.gov.au/policy/undated-ai-policy</link>
      </item></channel></rss>`;
    const result = await collect({
      sources: [RSS_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/rss': undatedRss,
        'https://www.example.gov.au/policy/undated-ai-policy':
          '<html><body><h1>AI governance policy</h1></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      minScoreForReview: 0.5,
    });

    expect(result.developments[0].publishedAt).toBeUndefined();
    expect(
      (result.reviewCandidates[0].proposedRecord as { effectiveDate?: string })
        .effectiveDate,
    ).toBeUndefined();
  });

  it('preserves the previous healthy timestamp when source coverage fails', async () => {
    const previousMeta = {
      lastCollectedAt: '2026-07-09T00:00:00.000Z',
      lastHealthyAt: '2026-07-09T00:00:00.000Z',
      lastUsableAt: '2026-07-09T00:00:00.000Z',
      lastReviewedAt: null,
      collector: {
        runCount: 1,
        lastRunSources: [],
        lastRunErrors: [],
        health: 'healthy' as const,
        dueSourceCount: 1,
        successfulSourceCount: 1,
        failedSourceCount: 0,
        skippedSourceCount: 0,
        successRate: 1,
        automaticSourceCount: 2,
        manualSourceCount: 0,
        sourceResults: [],
      },
    };
    const result = await collect({
      sources: [HTML_SOURCE, RSS_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      previousMeta,
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/news': 403,
        'https://www.example.gov.au/rss':
          '<html><body>Interstitial page with no feed</body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.meta.collector.health).toBe('failed');
    expect(result.meta.collector.successRate).toBe(0);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('no usable index or feed items'),
      ]),
    );
    expect(result.meta.lastHealthyAt).toBe(previousMeta.lastHealthyAt);
    expect(result.meta.lastUsableAt).toBe(previousMeta.lastUsableAt);
  });

  it('advances the usable anchor, not the healthy one, on a degraded run', async () => {
    const result = await collect({
      sources: [HTML_SOURCE, RSS_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/news': 403,
        'https://www.example.gov.au/rss': RSS_XML,
        'https://www.example.gov.au/media/ai-assurance-consultation':
          '<html><body>Official AI assurance consultation details.</body></html>',
      }),
      minHealthySourceRate: 0.5,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.meta.collector.health).toBe('degraded');
    expect(result.meta.lastHealthyAt).toBeNull();
    expect(result.meta.lastUsableAt).toBe('2026-07-10T00:00:00.000Z');
  });

  it('keeps advancing other sources\' lastSuccessAt while one source stands failed', async () => {
    const routes = {
      'https://www.example.gov.au/news': 403,
      'https://www.example.gov.au/rss': RSS_XML,
      'https://www.example.gov.au/media/ai-assurance-consultation':
        '<html><body>Official AI assurance consultation details.</body></html>',
    } as const;
    const run = (state: WatchState, at: string) =>
      collect({
        sources: [HTML_SOURCE, RSS_SOURCE],
        state,
        existingDevelopments: [],
        fetchImpl: fakeFetch(routes),
        minHealthySourceRate: 0.5,
        now: () => new Date(at),
      });

    const first = await run(emptyWatchState(), '2026-07-10T00:00:00.000Z');
    const second = await run(first.state, '2026-07-11T00:00:00.000Z');

    expect(second.state.sourceHealth).toEqual({
      [HTML_SOURCE.id]: {
        lastSuccessAt: null,
        firstFailureAt: '2026-07-10T00:00:00.000Z',
        consecutiveFailures: 2,
        lastFailureClass: 'identity_refused',
      },
      [RSS_SOURCE.id]: {
        lastSuccessAt: '2026-07-11T00:00:00.000Z',
        firstFailureAt: null,
        consecutiveFailures: 0,
        lastFailureClass: null,
      },
    });
    expect(second.meta.lastUsableAt).toBe('2026-07-11T00:00:00.000Z');
    expect(validateWatchState(second.state).errors).toEqual([]);
  });

  it('seeds an admitted source on its first check and emits from its second', async () => {
    const admitted: WatchSource = { ...HTML_SOURCE, admittedAt: '2026-07-09' };
    const pages = {
      'https://www.example.gov.au/news/ai-policy-framework':
        '<html><body><h1>New AI policy framework released</h1></body></html>',
      'https://www.example.gov.au/news/seen-before':
        '<html><body><h1>Existing AI governance standard update</h1></body></html>',
      'https://www.example.gov.au/news/ai-assurance-standard':
        '<html><body><h1>AI assurance standard published</h1></body></html>',
    };
    const first = await collect({
      sources: [admitted],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [admitted.url]: INDEX_HTML, ...pages }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });
    expect(first.developments).toEqual([]);
    expect(first.meta.collector.sourceResults[0]).toMatchObject({
      status: 'success',
      candidateCount: 2,
      newCandidateCount: 0,
    });
    expect(first.state.lastCheckedBySource[admitted.id]).toBe('2026-07-10T00:00:00.000Z');
    expect(validateWatchState(first.state).errors).toEqual([]);

    const grown = INDEX_HTML.replace(
      '<li><a href="/news/seen-before">',
      '<li><a href="/news/ai-assurance-standard">AI assurance standard published</a></li>\n    <li><a href="/news/seen-before">',
    );
    const second = await collect({
      sources: [admitted],
      state: first.state,
      existingDevelopments: first.developments,
      fetchImpl: fakeFetch({ [admitted.url]: grown, ...pages }),
      now: () => new Date('2026-07-11T00:00:00.000Z'),
    });
    expect(second.developments.map((development) => development.url)).toEqual([
      'https://www.example.gov.au/news/ai-assurance-standard',
    ]);
  });

  it('baselines direct documents and emits a lead only when content changes', async () => {
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      title: 'Test AI governance policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      dates: [
        {
          type: 'published',
          date: '2026-01-01',
          precision: 'day',
          primary: true,
          source: { url: DOCUMENT_SOURCE.url },
        },
      ],
      effectiveDate: '2026-01-01',
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: { url: DOCUMENT_SOURCE.url },
      },
    });
    const initial = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version one.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });

    expect(initial.developments).toEqual([]);
    expect(initial.meta.collector.sourceResults[0]).toMatchObject({
      itemCount: 1,
      candidateCount: 0,
    });

    const changed = await collect({
      sources: [DOCUMENT_SOURCE],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version two adds assurance.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(changed.developments).toHaveLength(1);
    expect(changed.developments[0].url).toBe(DOCUMENT_SOURCE.url);
    expect(changed.reviewCandidates).toHaveLength(1);
    expect(changed.reviewCandidates[0]).toMatchObject({
      targetPolicyId: trackedPolicy.id,
      sourceUrl: DOCUMENT_SOURCE.url,
      proposedRecord: {
        id: trackedPolicy.id,
        sourceUrl: DOCUMENT_SOURCE.url,
      },
    });
    expect(changed.state.sourceSnapshots[DOCUMENT_SOURCE.id].lastChangedAt).toBe(
      '2026-07-10T00:00:00.000Z',
    );

    const changedAgain = await collect({
      sources: [DOCUMENT_SOURCE],
      state: changed.state,
      existingDevelopments: changed.developments,
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version three adds review controls.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-20T00:00:00.000Z'),
    });

    expect(changedAgain.developments).toHaveLength(1);
    expect(changedAgain.developments[0].id).not.toBe(
      changed.developments[0].id,
    );

    const repeatedVersion = await collect({
      sources: [DOCUMENT_SOURCE],
      state: changedAgain.state,
      existingDevelopments: [
        ...changed.developments,
        ...changedAgain.developments,
      ],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version two adds assurance.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-30T00:00:00.000Z'),
    });

    expect(repeatedVersion.developments).toHaveLength(1);
    expect(repeatedVersion.developments[0].id).not.toBe(
      changed.developments[0].id,
    );
    expect(
      repeatedVersion.state.sourceSnapshots[DOCUMENT_SOURCE.id].changeCount,
    ).toBe(3);
  });

  it('dismisses an index change that links only recorded documents, and reads one that links a new document', async () => {
    const recordedPdf = 'https://www.example.gov.au/files/ai-guidelines.pdf';
    const newPdf = 'https://www.example.gov.au/files/ai-practice-note.pdf';
    const index = (rows: string) =>
      `<html><body><main><h1>Circulars</h1><ul>${rows}<li><a href="/files/ai-guidelines.pdf">AI Guidelines for Court Users</a></li></ul></main></body></html>`;
    const read = (state: WatchState, rows: string, day: string) =>
      collect({
        sources: [DOCUMENT_SOURCE],
        state,
        existingDevelopments: [],
        trackedUrls: [recordedPdf],
        fetchImpl: fakeFetch({
          [DOCUMENT_SOURCE.url]: index(rows),
          [recordedPdf]: AI_PDF,
          [newPdf]: AI_PDF,
        }),
        now: () => new Date(`2026-07-${day}T00:00:00.000Z`),
      });

    const baseline = await read(emptyWatchState(), '', '01');
    const unrelated = await read(
      baseline.state,
      '<li><a href="/files/interest-rates.pdf">Prescribed rates of interest</a></li>',
      '08',
    );

    expect(unrelated.errors).toEqual([]);
    expect(unrelated.developments).toEqual([]);
    expect(unrelated.reviewCandidates).toEqual([]);
    expect(
      Object.values(unrelated.state.seen).map((entry) => entry.status),
    ).toEqual(['dismissed']);

    const newDocument = await read(
      unrelated.state,
      '<li><a href="/files/ai-practice-note.pdf">AI practice note</a></li>',
      '15',
    );

    expect(newDocument.meta.collector.sourceResults[0]).toMatchObject({
      candidateCount: 1,
      newCandidateCount: 1,
    });
  });

  it('reads an index change that links a new document the fetch skipped, next to a recorded one', async () => {
    const recordedPdf = 'https://www.example.gov.au/files/ai-guidelines.pdf';
    const skippedPdf = 'https://www.example.gov.au/files/ai-practice-note.pdf';
    const index = (rows: string) =>
      `<html><body><main><h1>Circulars</h1><ul>${rows}<li><a href="/files/ai-guidelines.pdf">AI Guidelines for Court Users</a></li></ul></main></body></html>`;
    const read = (state: WatchState, rows: string, day: string) =>
      collect({
        sources: [DOCUMENT_SOURCE],
        state,
        existingDevelopments: [],
        trackedUrls: [recordedPdf],
        fetchImpl: fakeFetch({
          [DOCUMENT_SOURCE.url]: index(rows),
          [recordedPdf]: AI_PDF,
          // Answers without a body, so the fetch lists it under skippedLinked.
          [skippedPdf]: { body: '', contentType: 'application/pdf' },
        }),
        now: () => new Date(`2026-07-${day}T00:00:00.000Z`),
      });

    const baseline = await read(emptyWatchState(), '', '01');
    const skippedDocument = await read(
      baseline.state,
      '<li><a href="/files/ai-practice-note.pdf">AI practice note</a></li>',
      '08',
    );

    expect(skippedDocument.errors).toEqual([]);
    expect(skippedDocument.meta.collector.sourceResults[0]).toMatchObject({
      skippedLinked: [{ url: skippedPdf, because: 'no_document_bytes' }],
      candidateCount: 1,
      newCandidateCount: 1,
    });
    expect(
      Object.values(skippedDocument.state.seen).map((entry) => entry.status),
    ).not.toContain('dismissed');
  });

  it('stages a targeted review and withholds the policy when a document source is a verification alias', async () => {
    const canonicalUrl = 'https://www.example.gov.au/policies/ai-governance-current';
    const trackedPolicy = buildPolicy({
      id: 'tracked-alias-policy',
      title: 'Test AI governance policy',
      sourceUrl: canonicalUrl,
      verification: {
        status: 'verified',
        checkedAt: '2026-10-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: canonicalUrl,
          finalUrl: DOCUMENT_SOURCE.url,
          contentHash: 'a'.repeat(64),
        },
      },
    });

    const result = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version two adds assurance.</p></main></body></html>',
      }),
      now: () => new Date('2026-10-10T00:00:00.000Z'),
    });

    expect(result.reviewCandidates).toHaveLength(1);
    expect(result.reviewCandidates[0]).toMatchObject({
      targetPolicyId: trackedPolicy.id,
      proposedRecord: { id: trackedPolicy.id, sourceUrl: canonicalUrl },
    });
    expect(
      validateSourceReviews(result.reviewCandidates, {
        policies: [trackedPolicy],
        timelineEvents: [],
      }).errors,
    ).toEqual([]);

    const rerun = await collect({
      sources: [DOCUMENT_SOURCE],
      state: result.state,
      existingDevelopments: result.developments,
      trackedPolicies: [trackedPolicy],
      sourceReviews: result.reviewCandidates,
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version two adds assurance.</p></main></body></html>',
      }),
      now: () => new Date('2026-10-17T00:00:00.000Z'),
    });
    expect(rerun.reviewCandidates).toEqual([]);
    expect(
      Object.values(rerun.state.seen).filter(
        (entry) => entry.sourceId === DOCUMENT_SOURCE.id,
      ),
    ).toHaveLength(1);

    let sourceReviews: SourceReview[] = [];
    vi.doMock('@/lib/file-store', () => ({
      readJsonFile: async (filePath: string, fallback: unknown) =>
        filePath.endsWith('policies.json')
          ? [trackedPolicy]
          : filePath.endsWith('source-reviews.json')
            ? sourceReviews
            : fallback,
      writeJsonFile: vi.fn(),
    }));
    try {
      vi.resetModules();
      const { getPolicies } = await import('../data-service');
      expect((await getPolicies()).map((policy) => policy.id)).toEqual([
        trackedPolicy.id,
      ]);
      sourceReviews = result.reviewCandidates;
      expect(await getPolicies()).toEqual([]);
    } finally {
      vi.doUnmock('@/lib/file-store');
    }
  });

  it('compares a first document snapshot with the verified policy fingerprint', async () => {
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash: 'a'.repeat(64),
        },
      },
    });

    const result = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Changed since editorial verification.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.developments).toHaveLength(1);
    expect(result.reviewCandidates[0]).toMatchObject({
      targetPolicyId: trackedPolicy.id,
      sourceVersionSequence: 1,
    });
    expect(
      result.state.sourceSnapshots[DOCUMENT_SOURCE.id],
    ).toMatchObject({
      changeCount: 1,
      lastChangedAt: '2026-07-10T00:00:00.000Z',
    });
  });

  describe('a tracked record republished from another transport\'s capture', () => {
    const page = (text: string) =>
      `<html><body><main><h1>AI governance policy</h1><p>${text}</p></main></body></html>`;
    const editorialHash = 'd'.repeat(64);

    async function collectorReading(text: string): Promise<string> {
      const retrieved = await retrieveSource(DOCUMENT_SOURCE.url, {
        fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: page(text) }),
        hashLinkedDocuments: true,
      });
      return retrieved.evidence.contentHash as string;
    }

    function setup(readingHash: string, editorialRetrievedAt: string) {
      const trackedPolicy = buildPolicy({
        id: 'tracked-document-policy',
        sourceUrl: DOCUMENT_SOURCE.url,
        verification: {
          status: 'verified',
          checkedAt: '2026-11-05T22:01:46.968Z',
          checkedBy: 'reviewer',
          method: 'manual',
          source: {
            url: DOCUMENT_SOURCE.url,
            contentHash: editorialHash,
            retrievedAt: editorialRetrievedAt,
          },
        },
      });
      const state: WatchState = {
        ...emptyWatchState(),
        sourceSnapshots: {
          [DOCUMENT_SOURCE.id]: {
            contentHash: readingHash,
            firstCheckedAt: '2026-07-23T20:36:08.370Z',
            lastCheckedAt: '2026-11-05T19:30:18.660Z',
            lastChangedAt: '2026-07-23T20:36:08.370Z',
            changeCount: 1,
          },
        },
      };
      const run = (current: WatchState, text: string, day: string) =>
        collect({
          sources: [DOCUMENT_SOURCE],
          state: current,
          existingDevelopments: [],
          trackedUrls: [DOCUMENT_SOURCE.url],
          trackedPolicies: [trackedPolicy],
          fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: page(text) }),
          now: () => new Date(`${day}T19:34:38.995Z`),
        });
      return { trackedPolicy, state, run };
    }

    it('stages nothing while the page is unchanged since before the editor captured it, then detects a real change', async () => {
      const readingHash = await collectorReading('Version one.');
      const { trackedPolicy, state, run } = setup(
        readingHash,
        '2026-11-05T22:01:46.862Z',
      );

      const unchanged = await run(state, 'Version one.', '2026-11-11');
      expect(unchanged.reviewCandidates).toEqual([]);
      expect(unchanged.developments).toEqual([]);
      expect(unchanged.state.seen).toEqual({});
      expect(unchanged.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toEqual({
        contentHash: readingHash,
        firstCheckedAt: '2026-07-23T20:36:08.370Z',
        lastCheckedAt: '2026-11-11T19:34:38.995Z',
        lastChangedAt: '2026-07-23T20:36:08.370Z',
        changeCount: 1,
      });

      const changed = await run(unchanged.state, 'Version two.', '2026-11-18');
      expect(changed.reviewCandidates).toHaveLength(1);
      expect(changed.reviewCandidates[0]).toMatchObject({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 2,
      });
    });

    it('still stages a review when the editor captured the page before the collector first saw this reading', async () => {
      const readingHash = await collectorReading('Version one.');
      const { trackedPolicy, state, run } = setup(
        readingHash,
        '2026-07-01T00:00:00.000Z',
      );

      const result = await run(state, 'Version one.', '2026-11-11');
      expect(result.reviewCandidates).toHaveLength(1);
      expect(result.reviewCandidates[0]).toMatchObject({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 2,
      });
    });
  });

  describe('fingerprints stored before dcterms.created and the date platform were fingerprinted', () => {
    const drupalPage = (created: string, text = 'Version one.') => `
      <html><head>
        <meta name="Generator" content="Drupal 10 (https://www.drupal.org)">
        <meta name="dcterms.created" content="${created}">
      </head><body><main><h1>AI governance policy</h1><p>${text}</p></main></body></html>`;
    const plainPage = (head = '', text = 'Version one.') =>
      `<html><head>${head}</head><body><main><h1>AI governance policy</h1><p>${text}</p></main></body></html>`;

    async function storedLegacyFingerprint(text?: string): Promise<string> {
      const retrieved = await retrieveSource(DOCUMENT_SOURCE.url, {
        fetchImpl: fakeFetch({
          [DOCUMENT_SOURCE.url]: drupalPage('2026-06-01', text),
        }),
        hashLinkedDocuments: false,
      });
      return retrieved.earlierContentHashes?.[1] as string;
    }

    const transitionKey = (hash: string) =>
      `${DOCUMENT_SOURCE.url}#policai-change=${hash}:1`;
    const transitionEntry = (
      hash: string,
      status: 'pending' | 'processed',
    ): SeenCandidate => ({
      firstSeenAt: '2026-07-05T00:00:00.000Z',
      sourceId: DOCUMENT_SOURCE.id,
      status,
      attempts: 1,
      candidate: {
        title: 'AI governance policy',
        url: DOCUMENT_SOURCE.url,
        text: 'AI governance policy',
        changeFingerprint: `${hash}:1`,
      },
    });

    it('keeps a pending transition staged under the legacy fingerprint at sequence 1 while its content is unchanged (#249)', async () => {
      const verifiedHash = await storedLegacyFingerprint('Version zero.');
      const pendingHash = await storedLegacyFingerprint('Version one.');
      const trackedPolicy = buildPolicy({
        id: 'tracked-document-policy',
        sourceUrl: DOCUMENT_SOURCE.url,
        verification: {
          status: 'verified',
          checkedAt: '2026-07-01T00:00:00.000Z',
          checkedBy: 'reviewer',
          method: 'manual',
          source: { url: DOCUMENT_SOURCE.url, contentHash: verifiedHash },
        },
      });
      const state: WatchState = {
        ...emptyWatchState(),
        sourceSnapshots: {
          [DOCUMENT_SOURCE.id]: {
            contentHash: verifiedHash,
            firstCheckedAt: '2026-07-01T00:00:00.000Z',
            lastCheckedAt: '2026-07-05T00:00:00.000Z',
            changeCount: 0,
          },
        },
        seen: {
          [transitionKey(pendingHash)]: transitionEntry(pendingHash, 'pending'),
        },
      };

      const result = await collect({
        sources: [DOCUMENT_SOURCE],
        state,
        existingDevelopments: [],
        trackedUrls: [DOCUMENT_SOURCE.url],
        trackedPolicies: [trackedPolicy],
        fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: drupalPage('2026-06-01') }),
        now: () => new Date('2026-07-10T00:00:00.000Z'),
      });

      expect(
        result.reviewCandidates.map((review) => review.sourceVersionSequence),
      ).toEqual([1]);
      expect(Object.keys(result.state.seen)).toEqual([
        transitionKey(pendingHash),
      ]);
      expect(result.state.seen[transitionKey(pendingHash)].status).toBe(
        'processed',
      );
    });

    it('adopts a legacy transition published under a browser capture, then detects date metadata changes (#249)', async () => {
      const transitionHash = await storedLegacyFingerprint();
      const capturedHash = 'b'.repeat(64);
      const trackedPolicy = buildPolicy({
        id: 'tracked-document-policy',
        sourceUrl: DOCUMENT_SOURCE.url,
        verification: {
          status: 'verified',
          checkedAt: '2026-07-01T00:00:00.000Z',
          checkedBy: 'reviewer',
          method: 'manual',
          source: {
            url: DOCUMENT_SOURCE.url,
            contentHash: capturedHash,
            browserCapture: {
              method: 'browser',
              capturedAt: '2026-07-01T00:00:00.000Z',
              capturedBy: 'reviewer',
              notes: 'Captured in a controlled browser.',
              pageContentHash: capturedHash,
              characterCount: 40,
            },
          },
        },
      });
      const state: WatchState = {
        ...emptyWatchState(),
        sourceSnapshots: {
          [DOCUMENT_SOURCE.id]: {
            contentHash: transitionHash,
            firstCheckedAt: '2026-07-01T00:00:00.000Z',
            lastCheckedAt: '2026-07-05T00:00:00.000Z',
            changeCount: 1,
          },
        },
        seen: {
          [transitionKey(transitionHash)]: transitionEntry(
            transitionHash,
            'processed',
          ),
          [transitionKey(capturedHash)]: transitionEntry(
            capturedHash,
            'processed',
          ),
        },
      };
      const run = (current: WatchState, created: string, day: string) =>
        collect({
          sources: [DOCUMENT_SOURCE],
          state: current,
          existingDevelopments: [],
          trackedUrls: [DOCUMENT_SOURCE.url],
          trackedPolicies: [trackedPolicy],
          fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: drupalPage(created) }),
          now: () => new Date(`${day}T00:00:00.000Z`),
        });

      const unchanged = await run(state, '2026-06-01', '2026-07-10');
      expect(unchanged.reviewCandidates).toEqual([]);
      expect(
        unchanged.state.sourceSnapshots[DOCUMENT_SOURCE.id].contentHash,
      ).not.toBe(transitionHash);

      const redated = await run(unchanged.state, '2026-06-20', '2026-07-17');
      expect(redated.reviewCandidates).toHaveLength(1);
      expect(redated.reviewCandidates[0]).toMatchObject({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 2,
      });
    });

    it('adopts a legacy verified fingerprint for unchanged content, then detects date metadata changes (#249)', async () => {
      const legacyHash = await storedLegacyFingerprint();
      const trackedPolicy = buildPolicy({
        id: 'tracked-document-policy',
        sourceUrl: DOCUMENT_SOURCE.url,
        verification: {
          status: 'verified',
          checkedAt: '2026-07-01T00:00:00.000Z',
          checkedBy: 'reviewer',
          method: 'manual',
          source: { url: DOCUMENT_SOURCE.url, contentHash: legacyHash },
        },
      });
      const run = (state: WatchState, created: string, day: string) =>
        collect({
          sources: [DOCUMENT_SOURCE],
          state,
          existingDevelopments: [],
          trackedUrls: [DOCUMENT_SOURCE.url],
          trackedPolicies: [trackedPolicy],
          fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: drupalPage(created) }),
          now: () => new Date(`${day}T00:00:00.000Z`),
        });

      const unchanged = await run(emptyWatchState(), '2026-06-01', '2026-07-10');
      expect(unchanged.developments).toEqual([]);
      expect(unchanged.reviewCandidates).toEqual([]);
      const adopted = unchanged.state.sourceSnapshots[DOCUMENT_SOURCE.id];
      expect(adopted.contentHash).not.toBe(legacyHash);
      expect(adopted.lastChangedAt).toBeUndefined();

      const repeated = await run(unchanged.state, '2026-06-01', '2026-07-17');
      expect(repeated.reviewCandidates).toEqual([]);

      const redated = await run(repeated.state, '2026-06-20', '2026-07-24');
      expect(redated.reviewCandidates).toHaveLength(1);
      expect(redated.reviewCandidates[0]).toMatchObject({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 1,
      });
    });

    it('adopts a legacy snapshot fingerprint for unchanged content, then detects date metadata changes (#249)', async () => {
      const legacyHash = await storedLegacyFingerprint();
      const state: WatchState = {
        ...emptyWatchState(),
        sourceSnapshots: {
          [DOCUMENT_SOURCE.id]: {
            contentHash: legacyHash,
            firstCheckedAt: '2026-07-01T00:00:00.000Z',
            lastCheckedAt: '2026-07-01T00:00:00.000Z',
            changeCount: 0,
          },
        },
      };
      const run = (current: WatchState, created: string, day: string) =>
        collect({
          sources: [DOCUMENT_SOURCE],
          state: current,
          existingDevelopments: [],
          fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: drupalPage(created) }),
          now: () => new Date(`${day}T00:00:00.000Z`),
        });

      const unchanged = await run(state, '2026-06-01', '2026-07-10');
      const adopted = unchanged.state.sourceSnapshots[DOCUMENT_SOURCE.id];
      expect(unchanged.developments).toEqual([]);
      expect(adopted).toMatchObject({ changeCount: 0 });
      expect(adopted.contentHash).not.toBe(legacyHash);
      expect(adopted.lastChangedAt).toBeUndefined();

      const redated = await run(unchanged.state, '2026-06-20', '2026-07-24');
      expect(redated.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toMatchObject({
        changeCount: 1,
        lastChangedAt: '2026-07-24T00:00:00.000Z',
      });
    });

    describe('a page that gains a fingerprinted field after its current fingerprint was stored', () => {
      const trackedPolicy = (contentHash: string) =>
        buildPolicy({
          id: 'tracked-document-policy',
          sourceUrl: DOCUMENT_SOURCE.url,
          verification: {
            status: 'verified',
            checkedAt: '2026-07-01T00:00:00.000Z',
            checkedBy: 'reviewer',
            method: 'manual',
            source: { url: DOCUMENT_SOURCE.url, contentHash },
          },
        });
      const run = (
        state: WatchState,
        html: string,
        day: string,
        policy?: ReturnType<typeof buildPolicy>,
      ) =>
        collect({
          sources: [DOCUMENT_SOURCE],
          state,
          existingDevelopments: [],
          ...(policy
            ? { trackedUrls: [DOCUMENT_SOURCE.url], trackedPolicies: [policy] }
            : {}),
          fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: html }),
          now: () => new Date(`${day}T00:00:00.000Z`),
        });
      const currentFingerprint = async (html: string) =>
        (
          await retrieveSource(DOCUMENT_SOURCE.url, {
            fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: html }),
            hashLinkedDocuments: false,
          })
        ).evidence.contentHash as string;

      it('stages a review when a tracked page gains dcterms.created (#262)', async () => {
        const policy = trackedPolicy(await currentFingerprint(plainPage()));
        const baseline = await run(emptyWatchState(), plainPage(), '2026-07-10', policy);
        expect(baseline.reviewCandidates).toEqual([]);

        const dated = await run(
          baseline.state,
          plainPage('<meta name="dcterms.created" content="2026-06-01">'),
          '2026-07-17',
          policy,
        );
        expect(dated.reviewCandidates).toHaveLength(1);
        expect(dated.reviewCandidates[0]).toMatchObject({
          targetPolicyId: policy.id,
          sourceVersionSequence: 1,
        });
      });

      it('stages a review when a tracked page with dcterms.date becomes a GovCMS page (#262)', async () => {
        const dateOnly = plainPage('<meta name="dcterms.date" content="2025-03-01">');
        const policy = trackedPolicy(await currentFingerprint(dateOnly));
        const baseline = await run(emptyWatchState(), dateOnly, '2026-07-10', policy);
        expect(baseline.reviewCandidates).toEqual([]);

        const govcms = await run(
          baseline.state,
          plainPage(
            '<meta name="Generator" content="Drupal 10 (https://www.drupal.org)"><meta name="dcterms.date" content="2025-03-01">',
          ),
          '2026-07-17',
          policy,
        );
        expect(govcms.reviewCandidates).toHaveLength(1);
        expect(govcms.reviewCandidates[0]).toMatchObject({
          targetPolicyId: policy.id,
          sourceVersionSequence: 1,
        });
      });

      it('counts an untracked page gaining dcterms.created as a change (#262)', async () => {
        const baseline = await run(emptyWatchState(), plainPage(), '2026-07-10');
        expect(baseline.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toMatchObject({
          changeCount: 0,
        });

        const dated = await run(
          baseline.state,
          plainPage('<meta name="dcterms.created" content="2026-06-01">'),
          '2026-07-17',
        );
        expect(dated.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toMatchObject({
          changeCount: 1,
          lastChangedAt: '2026-07-17T00:00:00.000Z',
        });
        expect(dated.developments).toHaveLength(1);
      });
    });

    describe('fingerprints stored under the #244 keyed-set scheme', () => {
      const footerTimePage = (datetime: string) =>
        `<html><head></head><body><main><h1>AI governance policy</h1><p>Version one.</p></main><footer>Published <time datetime="${datetime}">x</time></footer></body></html>`;
      const sharedAttributePage = (published: string) =>
        plainPage(
          `<meta name="twitter:label1" property="article:published_time" content="${published}">`,
        );
      const storedKeyedSetFingerprint = async (html: string) =>
        (
          await retrieveSource(DOCUMENT_SOURCE.url, {
            fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: html }),
            hashLinkedDocuments: false,
          })
        ).earlierContentHashes?.[0] as string;
      const run = (
        state: WatchState,
        html: string,
        day: string,
        policy?: ReturnType<typeof buildPolicy>,
      ) =>
        collect({
          sources: [DOCUMENT_SOURCE],
          state,
          existingDevelopments: [],
          ...(policy
            ? { trackedUrls: [DOCUMENT_SOURCE.url], trackedPolicies: [policy] }
            : {}),
          fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: html }),
          now: () => new Date(`${day}T00:00:00.000Z`),
        });

      it('adopts a keyed-set verified fingerprint for unchanged content, then detects a footer publication time change', async () => {
        const storedHash = await storedKeyedSetFingerprint(footerTimePage('2026-01-01'));
        expect(storedHash).toMatch(/^[0-9a-f]{64}$/);
        const policy = buildPolicy({
          id: 'tracked-document-policy',
          sourceUrl: DOCUMENT_SOURCE.url,
          verification: {
            status: 'verified',
            checkedAt: '2026-07-01T00:00:00.000Z',
            checkedBy: 'reviewer',
            method: 'manual',
            source: { url: DOCUMENT_SOURCE.url, contentHash: storedHash },
          },
        });

        const unchanged = await run(
          emptyWatchState(),
          footerTimePage('2026-01-01'),
          '2026-07-10',
          policy,
        );
        expect(unchanged.developments).toEqual([]);
        expect(unchanged.reviewCandidates).toEqual([]);
        const adopted = unchanged.state.sourceSnapshots[DOCUMENT_SOURCE.id];
        expect(adopted.contentHash).not.toBe(storedHash);
        expect(adopted.lastChangedAt).toBeUndefined();

        const repeated = await run(
          unchanged.state,
          footerTimePage('2026-01-01'),
          '2026-07-17',
          policy,
        );
        expect(repeated.reviewCandidates).toEqual([]);

        const redated = await run(
          repeated.state,
          footerTimePage('2026-03-03'),
          '2026-07-24',
          policy,
        );
        expect(redated.reviewCandidates).toHaveLength(1);
        expect(redated.reviewCandidates[0]).toMatchObject({
          targetPolicyId: policy.id,
          sourceVersionSequence: 1,
        });
      });

      it('adopts a keyed-set snapshot fingerprint for unchanged content, then detects a shared-attribute date change', async () => {
        const storedHash = await storedKeyedSetFingerprint(sharedAttributePage('2026-01-01'));
        expect(storedHash).toMatch(/^[0-9a-f]{64}$/);
        const state: WatchState = {
          ...emptyWatchState(),
          sourceSnapshots: {
            [DOCUMENT_SOURCE.id]: {
              contentHash: storedHash,
              firstCheckedAt: '2026-07-01T00:00:00.000Z',
              lastCheckedAt: '2026-07-01T00:00:00.000Z',
              changeCount: 0,
            },
          },
        };

        const unchanged = await run(state, sharedAttributePage('2026-01-01'), '2026-07-10');
        const adopted = unchanged.state.sourceSnapshots[DOCUMENT_SOURCE.id];
        expect(unchanged.developments).toEqual([]);
        expect(adopted).toMatchObject({ changeCount: 0 });
        expect(adopted.contentHash).not.toBe(storedHash);
        expect(adopted.lastChangedAt).toBeUndefined();

        const redated = await run(
          unchanged.state,
          sharedAttributePage('2026-03-03'),
          '2026-07-24',
        );
        expect(redated.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toMatchObject({
          changeCount: 1,
          lastChangedAt: '2026-07-24T00:00:00.000Z',
        });
        expect(redated.developments).toHaveLength(1);
      });
    });
  });

  it('stages timeline re-verification when a tracked document changes', async () => {
    const trackedEvent = buildTimelineEvent({
      id: 'tracked-timeline-event',
      title: 'Senate inquiry into AI adoption and data centres',
      description: 'A Senate committee inquiry with a submissions deadline.',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash: 'a'.repeat(64),
        },
      },
    });

    const result = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedTimelineEvents: [trackedEvent],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>Senate inquiry</h1><p>Submissions now close on 1 September 2026.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-22T00:00:00.000Z'),
    });

    expect(result.developments).toHaveLength(1);
    expect(result.reviewCandidates).toEqual([
      expect.objectContaining({
        entryKind: 'timeline_event',
        targetTimelineEventId: trackedEvent.id,
        targetTimelineRevisionHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        sourceVersionSequence: 1,
        proposedRecord: expect.objectContaining({
          id: trackedEvent.id,
          sourceUrl: DOCUMENT_SOURCE.url,
        }),
      }),
    ]);
    expect(result.reviewCandidates[0].proposedRecord).not.toHaveProperty(
      'verification',
    );
    expect(
      validateSourceReviews(result.reviewCandidates, {
        policies: [],
        timelineEvents: [trackedEvent],
      }).errors,
    ).toEqual([]);
  });

  describe('a tracked page that alternates between two readings (#749)', () => {
    const PAGE_A =
      '<html><body><main><h1>Senate inquiry</h1><p>The committee will report by 23 March 2027.</p></main></body></html>';
    const PAGE_B =
      '<html><body><main><h1>Senate inquiry</h1><p>The committee will report by 23 March 2027.</p><p>Hearing program</p></main></body></html>';
    const trackedEvent = buildTimelineEvent({
      id: 'tracked-alternating-event',
      title: 'Senate inquiry into AI and data centres',
      description: 'A Senate committee inquiry with a reporting date.',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: { url: DOCUMENT_SOURCE.url, contentHash: 'a'.repeat(64) },
      },
    });

    interface Main {
      state: WatchState;
      reviews: SourceReview[];
      developments: Awaited<ReturnType<typeof collect>>['developments'];
    }

    const run = async (main: Main, page: string, day: string, replayedReviewIds: string[] = []) => {
      const result = await collect({
        sources: [DOCUMENT_SOURCE],
        state: main.state,
        existingDevelopments: main.developments,
        trackedUrls: [DOCUMENT_SOURCE.url],
        trackedTimelineEvents: [trackedEvent],
        sourceReviews: main.reviews,
        replayedReviewIds,
        fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: page }),
        now: () => new Date(`${day}T00:00:00.000Z`),
      });
      const next: Main = {
        state: result.state,
        reviews: [
          ...main.reviews.filter((review) => !result.retractedReviewIds.includes(review.id)),
          ...result.reviewCandidates.filter(
            (candidate) => !main.reviews.some((review) => review.id === candidate.id),
          ),
        ],
        developments: [...main.developments, ...result.developments],
      };
      return { result, next };
    };

    const twoReadings = async () => {
      const first = await run(
        { state: emptyWatchState(), reviews: [], developments: [] },
        PAGE_A,
        '2026-07-22',
      );
      const second = await run(first.next, PAGE_B, '2026-07-29');
      expect(second.next.reviews.map((review) => review.sourceVersionSequence)).toEqual([1, 2]);
      return second.next;
    };

    it('stages each reading once while its reviews are pending', async () => {
      const main = await twoReadings();

      const back = await run(main, PAGE_A, '2026-08-05');
      expect(back.result.reviewCandidates).toEqual([]);
      expect(back.result.developments).toEqual([]);

      const again = await run(back.next, PAGE_B, '2026-08-12');
      expect(again.result.reviewCandidates).toEqual([]);
      expect(again.result.developments).toEqual([]);
      expect(again.next.reviews.map((review) => review.sourceVersionSequence)).toEqual([1, 2]);
    });

    it('stages a returning reading when no review of the source is pending', async () => {
      const main = await twoReadings();
      const rejected: Main = {
        ...main,
        reviews: main.reviews.map((review) => ({
          ...review,
          status: 'rejected' as const,
          rejectionReason: 'No material change',
        })),
      };

      const back = await run(rejected, PAGE_A, '2026-08-05');
      expect(back.result.reviewCandidates).toEqual([
        expect.objectContaining({ sourceVersionSequence: 3 }),
      ]);
    });

    it('retracts a replayed review that re-staged an already staged reading', async () => {
      const main = await twoReadings();
      const [firstReview] = main.reviews;
      const [firstKey, firstEntry] = Object.entries(main.state.seen).find(
        ([, entry]) => entry.candidate?.changeFingerprint?.endsWith(':1'),
      ) as [string, SeenCandidate];
      const fingerprint = (firstEntry.candidate?.changeFingerprint as string).replace(/:1$/, ':3');
      const replayKey = firstKey.replace(/:1$/, ':3');
      const replayed: SourceReview = {
        ...firstReview,
        id: 'source-review-replayed-restage',
        sourceVersionSequence: 3,
      };
      const withReplay: Main = {
        ...main,
        state: {
          ...main.state,
          seen: {
            ...main.state.seen,
            [replayKey]: {
              ...firstEntry,
              status: 'awaiting_review',
              candidate: { ...(firstEntry.candidate as NonNullable<SeenCandidate['candidate']>), changeFingerprint: fingerprint },
            },
          },
        },
        reviews: [...main.reviews, replayed],
      };

      const next = await run(withReplay, PAGE_B, '2026-08-05', [replayed.id]);
      expect(next.result.retractedReviewIds).toEqual([replayed.id]);
      expect(next.result.state.seen[replayKey]).toBeUndefined();
      expect(next.result.reviewCandidates).toEqual([]);
    });
  });

  it('stages re-verification instead of silently baselining a verified policy without a fingerprint', async () => {
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-without-baseline',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: { url: DOCUMENT_SOURCE.url },
      },
    });

    const result = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Current bytes require editorial comparison before baselining.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.developments).toHaveLength(1);
    expect(result.reviewCandidates).toEqual([
      expect.objectContaining({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 1,
        analysis: expect.objectContaining({
          summary: expect.stringContaining('no stored source fingerprint'),
        }),
      }),
    ]);
    expect(
      result.state.sourceSnapshots[DOCUMENT_SOURCE.id],
    ).toMatchObject({ changeCount: 1 });
  });

  it('stages a valid re-verification review for a draft record whose primary date has no evidence yet', async () => {
    const draftPolicy = buildPolicy({
      id: 'draft-document-without-baseline',
      sourceUrl: DOCUMENT_SOURCE.url,
      dates: [{ type: 'published', date: '2026-06-24', precision: 'day', primary: true }],
      verification: {
        status: 'needs_review',
        source: { url: DOCUMENT_SOURCE.url, publishedAt: '2026-06-24', publishedAtPrecision: 'day' },
      },
    });

    const result = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [draftPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>On 24 June 2026 the department published this policy.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.reviewCandidates).toEqual([
      expect.objectContaining({ targetPolicyId: draftPolicy.id }),
    ]);
    expect(
      validateSourceReviews(result.reviewCandidates, {
        policies: [draftPolicy],
        timelineEvents: [],
      }).errors,
    ).toEqual([]);
  });

  it('anchors tracked documents to the canonical verified fingerprint', async () => {
    const versionABody =
      '<html><body><main><h1>AI governance policy</h1><p>Version A source.</p></main></body></html>';
    const versionBBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version B source.</p></main></body></html>';
    const versionA = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]: versionABody,
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const versionB = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]: versionBBody,
      }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    const versionAHash =
      versionA.state.sourceSnapshots[DOCUMENT_SOURCE.id].contentHash;
    const versionBHash =
      versionB.state.sourceSnapshots[DOCUMENT_SOURCE.id].contentHash;
    const reverifiedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-02T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash: versionBHash,
        },
      },
    });

    const staleSource = await collect({
      sources: [DOCUMENT_SOURCE],
      state: versionA.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [reverifiedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]: versionABody,
      }),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(staleSource.reviewCandidates).toEqual([
      expect.objectContaining({
        targetPolicyId: reverifiedPolicy.id,
        analysis: expect.objectContaining({
          summary: expect.stringContaining('source content'),
        }),
        sourceEvidence: expect.objectContaining({
          contentHash: versionAHash,
        }),
      }),
    ]);

    const currentSource = await collect({
      sources: [DOCUMENT_SOURCE],
      state: versionA.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [reverifiedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]: versionBBody,
      }),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(currentSource.errors).toEqual([]);
    expect(currentSource.developments).toEqual([]);
    expect(currentSource.reviewCandidates).toEqual([]);
    expect(currentSource.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toMatchObject({
      contentHash: versionBHash,
      lastCheckedAt: '2026-07-03T00:00:00.000Z',
      lastChangedAt: '2026-07-03T00:00:00.000Z',
    });
  });

  it('adopts its own reading of a version an editor published from a different capture', async () => {
    const versionABody =
      '<html><body><main><h1>AI governance policy</h1><p>Version A source.</p></main></body></html>';
    const versionBBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version B source.</p></main></body></html>';
    const initial = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: versionABody }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash: initial.state.sourceSnapshots[DOCUMENT_SOURCE.id].contentHash,
        },
      },
    });
    const changed = await collect({
      sources: [DOCUMENT_SOURCE],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: versionBBody }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    expect(changed.reviewCandidates).toHaveLength(1);
    const collectorHash = changed.reviewCandidates[0].sourceEvidence.contentHash;

    // The editor re-captures the page while publishing. The capture pipeline
    // fingerprints the same version differently from the collector.
    const editorialHash = 'e'.repeat(64);
    const publishedReview = {
      ...changed.reviewCandidates[0],
      status: 'published' as const,
      sourceEvidence: {
        ...changed.reviewCandidates[0].sourceEvidence,
        contentHash: editorialHash,
      },
      reviewedAt: '2026-07-02T01:00:00.000Z',
      reviewedBy: 'reviewer',
      publishedAt: '2026-07-02T02:00:00.000Z',
      updatedAt: '2026-07-02T02:00:00.000Z',
    };
    const republishedPolicy = {
      ...trackedPolicy,
      verification: {
        ...trackedPolicy.verification,
        checkedAt: '2026-07-02T01:00:00.000Z',
        source: { url: DOCUMENT_SOURCE.url, contentHash: editorialHash },
      },
    };

    const followUp = await collect({
      sources: [DOCUMENT_SOURCE],
      state: changed.state,
      sourceReviews: [publishedReview],
      existingDevelopments: changed.developments,
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [republishedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: versionBBody }),
      now: () => new Date('2026-07-09T00:00:00.000Z'),
    });

    expect(followUp.errors).toEqual([]);
    expect(followUp.developments).toEqual([]);
    expect(followUp.reviewCandidates).toEqual([]);
    expect(followUp.state.lastCheckedBySource[DOCUMENT_SOURCE.id]).toBe(
      '2026-07-09T00:00:00.000Z',
    );
    expect(followUp.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toMatchObject({
      contentHash: collectorHash,
      changeCount: 1,
      lastCheckedAt: '2026-07-09T00:00:00.000Z',
    });
    const collectorTransition = Object.values(followUp.state.seen).find(
      (entry) => entry.candidate?.changeFingerprint === `${collectorHash}:1`,
    );
    expect(collectorTransition?.status).toBe('processed');

    // A genuine change after adoption is still staged for review.
    const versionCBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version C source.</p></main></body></html>';
    const laterChange = await collect({
      sources: [DOCUMENT_SOURCE],
      state: followUp.state,
      sourceReviews: [publishedReview],
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [republishedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: versionCBody }),
      now: () => new Date('2026-07-16T00:00:00.000Z'),
    });
    expect(laterChange.reviewCandidates).toEqual([
      expect.objectContaining({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 2,
      }),
    ]);
  });

  it('keeps the previous direct-document snapshot when changed content cannot be extracted', async () => {
    const initial = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version one.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const previousSnapshot =
      initial.state.sourceSnapshots[DOCUMENT_SOURCE.id];
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash: previousSnapshot.contentHash,
        },
      },
    });

    const failedChange = await collect({
      sources: [DOCUMENT_SOURCE],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(failedChange.errors).toHaveLength(1);
    expect(failedChange.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toEqual(
      previousSnapshot,
    );
    expect(failedChange.state.lastCheckedBySource[DOCUMENT_SOURCE.id]).toBe(
      '2026-07-01T00:00:00.000Z',
    );
    expect(failedChange.reviewCandidates).toEqual([
      expect.objectContaining({
        targetPolicyId: trackedPolicy.id,
        sourceEvidence: expect.objectContaining({
          contentHash: expect.not.stringMatching(
            previousSnapshot.contentHash,
          ),
        }),
      }),
    ]);
    expect(failedChange.developments).toEqual([
      expect.objectContaining({
        status: 'detected',
        verification: expect.objectContaining({
          status: 'needs_review',
        }),
      }),
    ]);

    const failedVersionKey = Object.keys(failedChange.state.seen).find(
      (key) => key.includes('policai-change='),
    );
    expect(failedVersionKey).toBeDefined();
    failedChange.state.seen[failedVersionKey as string] = {
      ...failedChange.state.seen[failedVersionKey as string],
      status: 'failed',
      attempts: 5,
    };

    const exhaustedVersion = await collect({
      sources: [DOCUMENT_SOURCE],
      state: failedChange.state,
      existingDevelopments: failedChange.developments,
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-18T00:00:00.000Z'),
    });

    expect(exhaustedVersion.errors).toEqual([
      expect.stringContaining('manual review is required'),
    ]);
    expect(exhaustedVersion.developments).toEqual([]);
    expect(exhaustedVersion.reviewCandidates).toEqual([]);
    expect(exhaustedVersion.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      failureClass: 'parse',
      failedUrl: DOCUMENT_SOURCE.url,
    });
    expect(
      exhaustedVersion.state.lastCheckedBySource[DOCUMENT_SOURCE.id],
    ).toBe('2026-07-01T00:00:00.000Z');
  });

  it('advances lastCheckedBySource when a changed document is already awaiting review', async () => {
    const versionABody =
      '<html><body><main><h1>AI governance policy</h1><p>Version A.</p></main></body></html>';
    const versionBBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version B with updated guidance.</p></main></body></html>';

    const initial = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: versionABody }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });

    const trackedPolicy = buildPolicy({
      id: 'tracked-awaiting-review-policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash:
            initial.state.sourceSnapshots[DOCUMENT_SOURCE.id].contentHash,
        },
      },
    });

    const changed = await collect({
      sources: [DOCUMENT_SOURCE],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: versionBBody }),
      now: () => new Date('2026-07-05T00:00:00.000Z'),
    });

    expect(changed.reviewCandidates).toHaveLength(1);
    expect(changed.state.lastCheckedBySource[DOCUMENT_SOURCE.id]).toBe(
      '2026-07-05T00:00:00.000Z',
    );

    const recheck = await collect({
      sources: [DOCUMENT_SOURCE],
      state: changed.state,
      sourceReviews: changed.reviewCandidates,
      existingDevelopments: changed.developments,
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: versionBBody }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(recheck.errors).toEqual([]);
    expect(recheck.reviewCandidates).toEqual([]);
    expect(recheck.state.lastCheckedBySource[DOCUMENT_SOURCE.id]).toBe(
      '2026-07-10T00:00:00.000Z',
    );
  });

  it('retries a pending browser-strategy document version through the source retriever, not Firecrawl', async () => {
    const browserDocument: WatchSource = {
      ...DOCUMENT_SOURCE,
      fetchStrategy: 'browser',
    };
    const baseline = await collect({
      sources: [browserDocument],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({}),
      browserFetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version one.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const trackedPolicy = buildPolicy({
      id: 'tracked-browser-document-policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash:
            baseline.state.sourceSnapshots[DOCUMENT_SOURCE.id].contentHash,
        },
      },
    });
    const unreadableChange = fakeFetch({
      [DOCUMENT_SOURCE.url]: {
        body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
        contentType: 'application/pdf',
      },
    });

    const staged = await collect({
      sources: [browserDocument],
      state: baseline.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({}),
      browserFetchImpl: unreadableChange,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });
    const versionKeys = (state: WatchState) =>
      Object.keys(state.seen).filter((key) => key.includes('policai-change='));
    const [pendingVersion] = versionKeys(staged.state);
    expect(versionKeys(staged.state)).toEqual([pendingVersion]);
    expect(staged.state.seen[pendingVersion].status).toBe('pending');
    expect(staged.reviewCandidates).toHaveLength(1);

    const notDueState: WatchState = {
      ...staged.state,
      lastCheckedBySource: {
        ...staged.state.lastCheckedBySource,
        [DOCUMENT_SOURCE.id]: '2026-07-10T00:00:00.000Z',
      },
    };
    scrapeWithFirecrawl.mockImplementation(async (url: string) => ({
      ok: true,
      markdown: '# AI governance policy\n\nFirecrawl markdown rendering.',
      rawHtml: '<html><body><main><h1>AI governance policy</h1></main></body></html>',
      title: 'AI governance policy',
      finalUrl: url,
    }));

    const retried = await collect({
      sources: [browserDocument],
      state: notDueState,
      existingDevelopments: staged.developments,
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({}),
      browserFetchImpl: unreadableChange,
      now: () => new Date('2026-07-11T00:00:00.000Z'),
    });

    expect(retried.reviewCandidates).toEqual([]);
    expect(retried.developments).toEqual([]);
    expect(versionKeys(retried.state)).toEqual([pendingVersion]);
    expect(retried.state.seen[pendingVersion].status).toBe('pending');
    expect(retried.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toEqual(
      staged.state.sourceSnapshots[DOCUMENT_SOURCE.id],
    );
  });

  it('keeps a successfully classified update unresolved until editorial publication', async () => {
    const baselineBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version A baseline.</p></main></body></html>';
    const changedBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version B with new assurance obligations.</p></main></body></html>';
    const initial = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: baselineBody }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const baselineHash =
      initial.state.sourceSnapshots[DOCUMENT_SOURCE.id].contentHash;
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash: baselineHash,
        },
      },
    });
    const changed = await collect({
      sources: [DOCUMENT_SOURCE],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: changedBody }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    const changedReview = changed.reviewCandidates[0];
    const changedFingerprint = `${changedReview.sourceEvidence.contentHash}:1`;
    expect(
      Object.values(changed.state.seen).find(
        (entry) =>
          entry.candidate?.changeFingerprint === changedFingerprint,
      ),
    ).toMatchObject({ status: 'processed' });

    const reverted = await collect({
      sources: [DOCUMENT_SOURCE],
      state: changed.state,
      sourceReviews: [changedReview],
      existingDevelopments: changed.developments,
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: baselineBody }),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(reverted.reviewCandidates).toEqual([
      expect.objectContaining({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 2,
        notes: expect.stringContaining(
          'returned to the last verified fingerprint',
        ),
      }),
    ]);
    expect(
      Object.values(reverted.state.seen).find(
        (entry) =>
          entry.candidate?.changeFingerprint === changedFingerprint,
      ),
    ).toMatchObject({
      status: 'dismissed',
      lastError: 'Superseded by source transition 2',
    });
  });

  it('does not process a pending document version with bytes from a newer version', async () => {
    const weeklyDocument = {
      ...DOCUMENT_SOURCE,
      schedule: 'weekly' as const,
    };
    const initial = await collect({
      sources: [weeklyDocument],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [weeklyDocument.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version A baseline.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const baseline =
      initial.state.sourceSnapshots[weeklyDocument.id];
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: weeklyDocument.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: weeklyDocument.url,
          contentHash: baseline.contentHash,
        },
      },
    });
    const failedVersionB = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    const versionBHash =
      failedVersionB.reviewCandidates[0].sourceEvidence.contentHash;

    const retriedAgainstVersionC = await collect({
      sources: [weeklyDocument],
      state: failedVersionB.state,
      existingDevelopments: failedVersionB.developments,
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [weeklyDocument.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version C replaces the unreadable revision.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(
      retriedAgainstVersionC.state.sourceSnapshots[weeklyDocument.id],
    ).toEqual(baseline);
    expect(retriedAgainstVersionC.errors).toEqual([]);
    expect(retriedAgainstVersionC.reviewCandidates).toHaveLength(1);
    const versionCReview = retriedAgainstVersionC.reviewCandidates[0];
    expect(versionCReview.sourceEvidence.contentHash).not.toBe(
      versionBHash,
    );
    expect(
      versionCReview.linkedDevelopment?.verification.source.contentHash,
    ).toBe(versionCReview.sourceEvidence.contentHash);
    const pendingVersions = Object.values(
      retriedAgainstVersionC.state.seen,
    ).filter(
      (entry) =>
        entry.sourceId === weeklyDocument.id &&
        entry.candidate?.changeFingerprint,
    );
    expect(pendingVersions).toHaveLength(2);
    expect(
      pendingVersions.map((entry) => entry.status).sort(),
    ).toEqual(
      ['dismissed', 'pending'],
    );
    expect(
      pendingVersions.some((entry) =>
        entry.lastError?.includes(
          'Document content changed before the pending version',
        ),
      ),
    ).toBe(false);

    const reappearedVersionB = await collect({
      sources: [weeklyDocument],
      state: retriedAgainstVersionC.state,
      existingDevelopments: retriedAgainstVersionC.developments,
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-04T00:00:00.000Z'),
    });

    const transitions = Object.values(
      reappearedVersionB.state.seen,
    )
      .filter(
        (entry) =>
          entry.sourceId === weeklyDocument.id &&
          entry.candidate?.changeFingerprint,
      )
      .sort((left, right) =>
        (left.candidate?.changeFingerprint ?? '').localeCompare(
          right.candidate?.changeFingerprint ?? '',
        ),
      );
    expect(transitions).toHaveLength(3);
    expect(
      transitions.filter((entry) => entry.status === 'dismissed'),
    ).toHaveLength(2);
    expect(
      transitions.some(
        (entry) =>
          entry.status === 'pending' &&
          entry.candidate?.changeFingerprint === `${versionBHash}:3`,
      ),
    ).toBe(true);
    expect(reappearedVersionB.reviewCandidates).toEqual([
      expect.objectContaining({
        sourceVersionSequence: 3,
        sourceEvidence: expect.objectContaining({
          contentHash: versionBHash,
        }),
      }),
    ]);
  });

  it('stages a baseline-reversion review when an unreadable change returns to the verified bytes', async () => {
    const weeklyDocument = {
      ...DOCUMENT_SOURCE,
      schedule: 'weekly' as const,
    };
    const baselineBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version A baseline.</p></main></body></html>';
    const initial = await collect({
      sources: [weeklyDocument],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: baselineBody,
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const baseline = initial.state.sourceSnapshots[weeklyDocument.id];
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: weeklyDocument.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: weeklyDocument.url,
          contentHash: baseline.contentHash,
        },
      },
    });
    const unreadableChange = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    const changedHash =
      unreadableChange.reviewCandidates[0].sourceEvidence.contentHash;

    const reverted = await collect({
      sources: [weeklyDocument],
      state: unreadableChange.state,
      existingDevelopments: unreadableChange.developments,
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: baselineBody,
      }),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(reverted.errors).toEqual([]);
    expect(reverted.reviewCandidates).toEqual([
      expect.objectContaining({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 2,
        notes: expect.stringContaining(
          'returned to the last verified fingerprint',
        ),
        sourceEvidence: expect.objectContaining({
          contentHash: baseline.contentHash,
        }),
      }),
    ]);
    const transitions = Object.values(reverted.state.seen).filter(
      (entry) =>
        entry.sourceId === weeklyDocument.id &&
        entry.candidate?.changeFingerprint,
    );
    expect(transitions).toHaveLength(2);
    expect(transitions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: 'dismissed',
          candidate: expect.objectContaining({
            changeFingerprint: `${changedHash}:1`,
          }),
        }),
        expect.objectContaining({
          status: 'pending',
          candidate: expect.objectContaining({
            changeFingerprint: `${baseline.contentHash}:2`,
          }),
        }),
      ]),
    );

    const approvedReview = {
      ...unreadableChange.reviewCandidates[0],
      status: 'approved' as const,
      reviewedAt: '2026-07-02T12:00:00.000Z',
      reviewedBy: 'reviewer',
      approvalNotes: 'Verified replacement pending publication',
      updatedAt: '2026-07-02T12:00:00.000Z',
    };
    const revertedAfterApproval = await collect({
      sources: [weeklyDocument],
      state: unreadableChange.state,
      sourceReviews: [approvedReview],
      existingDevelopments: unreadableChange.developments,
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: baselineBody,
      }),
      now: () => new Date('2026-07-03T12:00:00.000Z'),
    });

    expect(revertedAfterApproval.reviewCandidates).toEqual([
      expect.objectContaining({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 2,
        notes: expect.stringContaining(
          'returned to the last verified fingerprint',
        ),
      }),
    ]);
    expect(
      Object.values(revertedAfterApproval.state.seen).find(
        (entry) =>
          entry.candidate?.changeFingerprint === `${changedHash}:1`,
      ),
    ).toMatchObject({
      status: 'dismissed',
      lastError: 'Superseded by source transition 2',
    });
  });

  it('recovers document version ordering from a review persisted before watch state', async () => {
    const weeklyDocument = {
      ...DOCUMENT_SOURCE,
      schedule: 'weekly' as const,
    };
    const initial = await collect({
      sources: [weeklyDocument],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [weeklyDocument.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version A baseline.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const baseline = initial.state.sourceSnapshots[weeklyDocument.id];
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: weeklyDocument.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: weeklyDocument.url,
          contentHash: baseline.contentHash,
        },
      },
    });
    const versionB = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    const persistedReview = versionB.reviewCandidates[0];

    const recoveredRetry = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      sourceReviews: [persistedReview],
      existingDevelopments: versionB.developments,
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-02T12:00:00.000Z'),
    });
    const recoveredTransition = Object.values(
      recoveredRetry.state.seen,
    ).find(
      (entry) =>
        entry.candidate?.changeFingerprint ===
        `${persistedReview.sourceEvidence.contentHash}:1`,
    );

    expect(recoveredTransition).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastError: expect.any(String),
    });
    expect(recoveredRetry.errors).toEqual([
      expect.stringContaining('candidate retrieval failure'),
    ]);

    const versionC = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      sourceReviews: [persistedReview],
      existingDevelopments: versionB.developments,
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [weeklyDocument.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version C after the partial review write.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(persistedReview.sourceVersionSequence).toBe(1);
    expect(versionC.reviewCandidates).toEqual([
      expect.objectContaining({
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 2,
      }),
    ]);
  });

  it('allocates a new transition when a historical hash returns after the baseline moved', async () => {
    const weeklyDocument = {
      ...DOCUMENT_SOURCE,
      schedule: 'weekly' as const,
    };
    const baselineBody =
      '<html><body><main><h1>AI governance policy</h1><p>Editorial baseline B.</p></main></body></html>';
    const historicalBody =
      '<html><body><main><h1>AI governance policy</h1><p>Historical version C.</p></main></body></html>';
    const initial = await collect({
      sources: [weeklyDocument],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [weeklyDocument.url]: baselineBody }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const baseline = initial.state.sourceSnapshots[weeklyDocument.id];
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: weeklyDocument.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: weeklyDocument.url,
          contentHash: baseline.contentHash,
        },
      },
    });
    const historical = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [weeklyDocument.url]: historicalBody }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    expect(historical.reviewCandidates[0].sourceVersionSequence).toBe(1);

    const movedBaselineState = {
      ...historical.state,
      sourceSnapshots: {
        ...historical.state.sourceSnapshots,
        [weeklyDocument.id]: {
          ...historical.state.sourceSnapshots[weeklyDocument.id],
          contentHash: baseline.contentHash,
        },
      },
    };
    const returnedHistorical = await collect({
      sources: [weeklyDocument],
      state: movedBaselineState,
      existingDevelopments: historical.developments,
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [weeklyDocument.url]: historicalBody }),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(returnedHistorical.reviewCandidates).toEqual([
      expect.objectContaining({
        sourceVersionSequence: 2,
        sourceEvidence: expect.objectContaining({
          contentHash:
            historical.reviewCandidates[0].sourceEvidence.contentHash,
        }),
      }),
    ]);
  });

  it('preserves first discovery timestamps when enriching a persisted document transition', async () => {
    const weeklyDocument = {
      ...DOCUMENT_SOURCE,
      schedule: 'weekly' as const,
    };
    const baselineBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version A baseline.</p></main></body></html>';
    const changedBody =
      '<html><body><main><h1>AI governance policy</h1><p>Version B with source-backed changes.</p></main></body></html>';
    const initial = await collect({
      sources: [weeklyDocument],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [weeklyDocument.url]: baselineBody }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const baseline = initial.state.sourceSnapshots[weeklyDocument.id];
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: weeklyDocument.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: weeklyDocument.url,
          contentHash: baseline.contentHash,
        },
      },
    });
    const firstAttempt = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [weeklyDocument.url]: changedBody }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    const persistedReview = firstAttempt.reviewCandidates[0];
    const persistedDevelopment = firstAttempt.developments[0];

    const enrichedRetry = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      sourceReviews: [persistedReview],
      existingDevelopments: [persistedDevelopment],
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({ [weeklyDocument.url]: changedBody }),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(enrichedRetry.reviewCandidates[0]).toMatchObject({
      id: persistedReview.id,
      discoveredAt: persistedReview.discoveredAt,
      linkedDevelopment: {
        detectedAt: persistedDevelopment.detectedAt,
      },
    });
    expect(enrichedRetry.developments[0]).toMatchObject({
      id: persistedDevelopment.id,
      detectedAt: persistedDevelopment.detectedAt,
    });
  });

  it('reconciles a published manual document review with failed watch state', async () => {
    const weeklyDocument = {
      ...DOCUMENT_SOURCE,
      schedule: 'weekly' as const,
    };
    const initial = await collect({
      sources: [weeklyDocument],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [weeklyDocument.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version A baseline.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const baseline = initial.state.sourceSnapshots[weeklyDocument.id];
    const trackedPolicy = buildPolicy({
      id: 'tracked-document-policy',
      sourceUrl: weeklyDocument.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: weeklyDocument.url,
          contentHash: baseline.contentHash,
        },
      },
    });
    const changed = await collect({
      sources: [weeklyDocument],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      force: true,
      fetchImpl: fakeFetch({
        [weeklyDocument.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-02T00:00:00.000Z'),
    });
    const persistedReview = changed.reviewCandidates[0];
    const transitionKey = Object.keys(changed.state.seen).find(
      (key) =>
        changed.state.seen[key].candidate?.changeFingerprint ===
        `${persistedReview.sourceEvidence.contentHash}:1`,
    );
    expect(transitionKey).toBeDefined();
    const failedState = {
      ...changed.state,
      seen: {
        ...changed.state.seen,
        [transitionKey as string]: {
          ...changed.state.seen[transitionKey as string],
          status: 'failed' as const,
          attempts: 5,
          lastError: 'Automatic extraction requires OCR',
        },
      },
      sourceSnapshots: { ...changed.state.sourceSnapshots },
    };
    const publishedReview = {
      ...persistedReview,
      status: 'published' as const,
      reviewedAt: '2026-07-02T01:00:00.000Z',
      reviewedBy: 'reviewer',
      publishedAt: '2026-07-02T02:00:00.000Z',
      updatedAt: '2026-07-02T02:00:00.000Z',
    };

    const recovered = await collect({
      sources: [weeklyDocument],
      state: failedState,
      sourceReviews: [publishedReview],
      existingDevelopments: changed.developments,
      trackedUrls: [weeklyDocument.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({}),
      now: () => new Date('2026-07-03T00:00:00.000Z'),
    });

    expect(recovered.errors).toEqual([]);
    expect(recovered.developments).toEqual([]);
    expect(recovered.state.seen[transitionKey as string]).toMatchObject({
      status: 'processed',
      attempts: 5,
      processedAt: publishedReview.publishedAt,
    });
    expect(
      recovered.state.seen[transitionKey as string].lastError,
    ).toBeUndefined();
    expect(recovered.state.sourceSnapshots[weeklyDocument.id]).toMatchObject({
      contentHash: persistedReview.sourceEvidence.contentHash,
      changeCount: 1,
      lastCheckedAt: persistedReview.sourceEvidence.retrievedAt,
      lastChangedAt: publishedReview.reviewedAt,
    });
    expect(recovered.state.lastCheckedBySource[weeklyDocument.id]).toBe(
      persistedReview.sourceEvidence.retrievedAt,
    );
  });

  describe('recoverPersistedDocumentTransitions snapshot monotonicity', () => {
    const weeklyDocument = {
      ...DOCUMENT_SOURCE,
      schedule: 'weekly' as const,
    };

    /**
     * Runs the recovery path directly: an approved review for version 1 of a
     * tracked document is replayed against an incoming state that already
     * carries a fresher direct-document observation. Mirrors the live
     * run 20260922T193320Z-8dfcdae7 shape where the collector observed the
     * source on 09-22 but the staged review's evidence is dated 08-07.
     */
    async function recoverWithSnapshot(input: {
      previousSnapshot?: SourceSnapshot;
      lastCheckedBySource?: string;
      retrievedAt: string;
      reviewedAt: string;
    }): Promise<WatchState> {
      const trackedPolicy = buildPolicy({
        id: 'tracked-document-policy',
        sourceUrl: weeklyDocument.url,
        verification: {
          status: 'verified',
          checkedAt: input.lastCheckedBySource ?? input.retrievedAt,
          checkedBy: 'reviewer',
          method: 'manual',
          source: {
            url: weeklyDocument.url,
            contentHash: input.previousSnapshot?.contentHash ?? 'a'.repeat(64),
          },
        },
      });
      const linkedDevelopment = {
        id: 'dev-recovery-regression',
        title: trackedPolicy.title,
        url: weeklyDocument.url,
        sourceId: weeklyDocument.id,
        sourceName: weeklyDocument.name,
        jurisdiction: weeklyDocument.jurisdiction,
        detectedAt: '2026-08-07T05:10:36.000Z',
        relevanceScore: 1,
        classification: 'heuristic' as const,
        assessment: {
          method: 'heuristic' as const,
          assessedAt: '2026-08-07T05:10:36.000Z',
          promptVersion: 'source-hash-change-v1',
        },
        verification: {
          status: 'needs_review' as const,
          source: {
            url: weeklyDocument.url,
            contentHash: input.previousSnapshot?.contentHash ?? 'a'.repeat(64),
          },
        },
        status: 'detected' as const,
      };
      const review: SourceReview = {
        linkedDevelopment,
        id: 'source-review-recovery-regression',
        sourceUrl: weeklyDocument.url,
        title: trackedPolicy.title,
        entryKind: 'policy',
        targetPolicyId: trackedPolicy.id,
        sourceVersionSequence: 1,
        status: 'published',
        discoveredAt: '2026-08-07T05:10:36.000Z',
        createdBy: 'collector',
        analysis: {
          isRelevant: true,
          relevanceScore: 1,
          suggestedType: trackedPolicy.type,
          suggestedJurisdiction: trackedPolicy.jurisdiction,
          summary: 'Recovered version 1 transition for the tracked document.',
        },
        sourceEvidence: {
          url: weeklyDocument.url,
          retrievedAt: input.retrievedAt,
          contentHash: input.previousSnapshot?.contentHash ?? 'a'.repeat(64),
        },
        proposedRecord: {
          id: trackedPolicy.id,
          title: trackedPolicy.title,
          description: trackedPolicy.description,
          sourceUrl: trackedPolicy.sourceUrl,
          jurisdiction: trackedPolicy.jurisdiction,
          type: trackedPolicy.type,
          status: trackedPolicy.status,
          agencies: trackedPolicy.agencies,
          content: trackedPolicy.content,
          aiSummary: trackedPolicy.aiSummary,
          tags: trackedPolicy.tags,
          themes: trackedPolicy.themes,
          createdAt: trackedPolicy.createdAt,
          updatedAt: trackedPolicy.updatedAt,
        },
        reviewedAt: input.reviewedAt,
        reviewedBy: 'reviewer',
        updatedAt: input.reviewedAt,
      };

      const result = await collect({
        sources: [weeklyDocument],
        state: {
          seen: {},
          lastCheckedBySource: input.lastCheckedBySource
            ? { [weeklyDocument.id]: input.lastCheckedBySource }
            : {},
          sourceSnapshots: input.previousSnapshot
            ? { [weeklyDocument.id]: input.previousSnapshot }
            : {},
          hosts: {},
          sourceHealth: {},
        },
        sourceReviews: [review],
        existingDevelopments: [],
        trackedUrls: [weeklyDocument.url],
        trackedPolicies: [trackedPolicy],
        fetchImpl: fakeFetch({}),
        now: () => new Date('2026-09-22T08:23:23.603Z'),
      });
      return result.state;
    }
    it('does not regress lastCheckedAt when the review evidence is older than the observed state', async () => {
      const state = await recoverWithSnapshot({
        previousSnapshot: {
          contentHash: 'a'.repeat(64),
          firstCheckedAt: '2026-07-29T20:30:22.291Z',
          lastCheckedAt: '2026-09-22T08:23:23.603Z',
          lastChangedAt: '2026-09-01T00:00:00.000Z',
          changeCount: 1,
        },
        lastCheckedBySource: '2026-09-22T08:23:23.603Z',
        retrievedAt: '2026-08-07T05:10:37.597Z',
        reviewedAt: '2026-09-01T00:00:00.000Z',
      });

      // The observed timestamp wins: recovery is re-derivation, not an
      // observation, so it can never move lastCheckedAt backwards.
      expect(state.sourceSnapshots[weeklyDocument.id]).toMatchObject({
        contentHash: 'a'.repeat(64),
        firstCheckedAt: '2026-07-29T20:30:22.291Z',
        lastCheckedAt: '2026-09-22T08:23:23.603Z',
        lastChangedAt: '2026-09-01T00:00:00.000Z',
        changeCount: 1,
      });
      expect(state.lastCheckedBySource[weeklyDocument.id]).toBe(
        '2026-09-22T08:23:23.603Z',
      );
    });

    it('adopts a newer review-derived timestamp without forward-blocking', async () => {
      const state = await recoverWithSnapshot({
        previousSnapshot: {
          contentHash: 'a'.repeat(64),
          firstCheckedAt: '2026-07-29T20:30:22.291Z',
          lastCheckedAt: '2026-08-07T05:10:37.597Z',
          lastChangedAt: '2026-08-07T05:10:38.082Z',
          changeCount: 1,
        },
        lastCheckedBySource: '2026-08-07T05:10:37.597Z',
        retrievedAt: '2026-09-22T08:23:23.603Z',
        reviewedAt: '2026-09-22T08:00:00.000Z',
      });

      expect(state.sourceSnapshots[weeklyDocument.id]).toMatchObject({
        contentHash: 'a'.repeat(64),
        firstCheckedAt: '2026-07-29T20:30:22.291Z',
        lastCheckedAt: '2026-09-22T08:23:23.603Z',
        changeCount: 1,
      });
      expect(state.lastCheckedBySource[weeklyDocument.id]).toBe(
        '2026-09-22T08:23:23.603Z',
      );
    });

    it('behaves as before when the incoming state has no previous snapshot', async () => {
      const state = await recoverWithSnapshot({
        retrievedAt: '2026-08-07T05:10:37.597Z',
        reviewedAt: '2026-08-07T05:10:38.082Z',
      });

      expect(state.sourceSnapshots[weeklyDocument.id]).toEqual({
        contentHash: 'a'.repeat(64),
        firstCheckedAt: '2026-08-07T05:10:37.597Z',
        lastCheckedAt: '2026-08-07T05:10:37.597Z',
        lastChangedAt: '2026-08-07T05:10:38.082Z',
        changeCount: 1,
      });
      expect(state.lastCheckedBySource[weeklyDocument.id]).toBe(
        '2026-08-07T05:10:37.597Z',
      );
    });

    it('fills a missing lastCheckedBySource entry from the fresher snapshot timestamp', async () => {
      const state = await recoverWithSnapshot({
        previousSnapshot: {
          contentHash: 'a'.repeat(64),
          firstCheckedAt: '2026-07-29T20:30:22.291Z',
          lastCheckedAt: '2026-09-22T08:23:23.603Z',
          lastChangedAt: '2026-08-07T05:10:38.082Z',
          changeCount: 1,
        },
        retrievedAt: '2026-08-07T05:10:37.597Z',
        reviewedAt: '2026-08-07T05:10:38.082Z',
      });

      expect(state.sourceSnapshots[weeklyDocument.id].lastCheckedAt).toBe(
        '2026-09-22T08:23:23.603Z',
      );
      expect(state.lastCheckedBySource[weeklyDocument.id]).toBe(
        '2026-09-22T08:23:23.603Z',
      );
    });

    it('preserves the 2026-09-22 vic-ai snapshot against the 2026-08-07 review evidence', async () => {
      // Exact regressed field shape from live run
      // 20260922T193320Z-8dfcdae7 (PR #106, dc8f6e0).
      const state = await recoverWithSnapshot({
        previousSnapshot: {
          contentHash:
            '6013a3f65fd755391a25c8768410318375421342c47621c337baf604fe5abc71',
          firstCheckedAt: '2026-07-29T20:30:22.291Z',
          lastCheckedAt: '2026-09-22T08:23:23.603Z',
          lastChangedAt: '2026-08-07T05:10:38.082Z',
          changeCount: 1,
        },
        lastCheckedBySource: '2026-09-22T08:23:23.603Z',
        retrievedAt: '2026-08-07T05:10:37.597Z',
        reviewedAt: '2026-08-07T05:10:38.082Z',
      });

      expect(state.sourceSnapshots[weeklyDocument.id]).toMatchObject({
        contentHash:
          '6013a3f65fd755391a25c8768410318375421342c47621c337baf604fe5abc71',
        firstCheckedAt: '2026-07-29T20:30:22.291Z',
        // The regressed value must stay at the observed 09-22 timestamp.
        lastCheckedAt: '2026-09-22T08:23:23.603Z',
        lastChangedAt: '2026-08-07T05:10:38.082Z',
        changeCount: 1,
      });
      expect(state.lastCheckedBySource[weeklyDocument.id]).toBe(
        '2026-09-22T08:23:23.603Z',
      );
    });
  });

  it('does not baseline an unreadable direct document', async () => {
    const result = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]: {
          body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
          contentType: 'application/pdf',
        },
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors).toHaveLength(1);
    expect(result.state.sourceSnapshots[DOCUMENT_SOURCE.id]).toBeUndefined();
    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      coverageEligible: true,
    });
  });

  it('processes fresh discoveries without allowing failed retries to monopolise the run', async () => {
    const state = emptyWatchState();
    const pendingUrls = Array.from(
      { length: 5 },
      (_, index) => `https://www.example.gov.au/news/pending-${index + 1}`,
    );
    for (const [index, url] of pendingUrls.entries()) {
      state.seen[url] = {
        firstSeenAt: `2026-07-0${index + 1}T00:00:00.000Z`,
        sourceId: HTML_SOURCE.id,
        status: 'pending',
        attempts: 3,
        lastAttemptAt: `2026-07-0${index + 1}T00:00:00.000Z`,
        candidate: {
          title: `Pending AI policy ${index + 1}`,
          url,
          text: 'AI policy',
        },
      };
    }
    const freshUrl =
      'https://www.example.gov.au/news/fresh-ai-policy-development';
    const indexHtml = `<html><body><main><ul class="news-list"><li><a href="${freshUrl}">Fresh AI policy development</a></li></ul></main></body></html>`;
    const routes: Record<string, FakeRoute> = {
      [HTML_SOURCE.url]: indexHtml,
      [freshUrl]:
        '<html><body><h1>Fresh AI policy development</h1></body></html>',
    };
    for (const url of pendingUrls) routes[url] = 503;

    const result = await collect({
      sources: [HTML_SOURCE],
      state,
      existingDevelopments: [],
      maxItemsPerSource: 5,
      fetchImpl: fakeFetch(routes),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.developments.map((item) => item.url)).toContain(freshUrl);
    expect(
      pendingUrls.filter(
        (url) => result.state.seen[url].attempts === 4,
      ),
    ).toHaveLength(4);
    expect(
      pendingUrls.filter(
        (url) => result.state.seen[url].attempts === 3,
      ),
    ).toHaveLength(1);
  });

  it('reserves a retry slot when the per-source limit is one', async () => {
    const state = emptyWatchState();
    const pendingUrl = 'https://www.example.gov.au/news/pending-retry';
    const freshUrl = 'https://www.example.gov.au/news/fresh-discovery';
    state.seen[pendingUrl] = {
      firstSeenAt: '2026-07-01T00:00:00.000Z',
      sourceId: HTML_SOURCE.id,
      status: 'pending',
      attempts: 1,
      candidate: {
        title: 'Pending AI policy retry',
        url: pendingUrl,
        text: 'AI policy',
      },
    };
    const indexHtml = `<html><body><main><ul class="news-list"><li><a href="${freshUrl}">Fresh AI policy development</a></li></ul></main></body></html>`;

    const result = await collect({
      sources: [HTML_SOURCE],
      state,
      existingDevelopments: [],
      maxItemsPerSource: 1,
      fetchImpl: fakeFetch({
        [HTML_SOURCE.url]: indexHtml,
        [pendingUrl]: 503,
        [freshUrl]: '<html><body><h1>Fresh AI policy development</h1></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.state.seen[pendingUrl].attempts).toBe(2);
    expect(result.state.seen[freshUrl]).toMatchObject({
      status: 'pending',
      attempts: 0,
    });
  });
});

describe('collect browser fallback', () => {
  it('retries a blocked source through the browser retriever', async () => {
    const fetchImpl = fakeFetch({
      'https://www.example.gov.au/news': 403,
      'https://www.example.gov.au/news/ai-policy-framework': 403,
    });
    const browserFetchImpl = fakeFetch({
      'https://www.example.gov.au/news': INDEX_HTML,
      'https://www.example.gov.au/news/ai-policy-framework':
        '<html><body><h1>New AI policy framework released</h1></body></html>',
      'https://www.example.gov.au/news/seen-before':
        '<html><body><h1>Existing AI governance standard update</h1></body></html>',
    });

    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(fetchImpl).toHaveBeenCalled();
    expect(browserFetchImpl).toHaveBeenCalled();
    expect(result.errors).toEqual([]);
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
    expect(
      result.developments.map((development) => development.url),
    ).toContain('https://www.example.gov.au/news/ai-policy-framework');
  });

  it('uses the browser retriever directly for browser-strategy sources', async () => {
    const browserSource: WatchSource = {
      ...HTML_SOURCE,
      fetchStrategy: 'browser',
    };
    const fetchImpl = fakeFetch({});
    const browserFetchImpl = fakeFetch({
      'https://www.example.gov.au/news': INDEX_HTML,
      'https://www.example.gov.au/news/ai-policy-framework':
        '<html><body><h1>New AI policy framework released</h1></body></html>',
      'https://www.example.gov.au/news/seen-before':
        '<html><body><h1>Existing AI governance standard update</h1></body></html>',
    });

    const result = await collect({
      sources: [browserSource],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(browserFetchImpl).toHaveBeenCalled();
    expect(result.errors).toEqual([]);
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
  });

  it('tries Firecrawl before the headless browser for a browser-strategy candidate page', async () => {
    const browserSource: WatchSource = {
      ...HTML_SOURCE,
      fetchStrategy: 'browser',
    };
    const fetchImpl = fakeFetch({});
    // The index itself is still retrieved through the headless browser —
    // Firecrawl only stands in for the per-candidate page fetch — so the
    // index route must resolve for the source to discover any candidates.
    const browserFetchImpl = fakeFetch({
      'https://www.example.gov.au/news': INDEX_HTML,
    });
    scrapeWithFirecrawl.mockImplementation(async (url: string) => ({
      ok: true,
      markdown: `# New AI policy framework released\n\nFirecrawl-sourced content for ${url}.`,
      rawHtml: '<html><body><main><h1>New AI policy framework released</h1></main></body></html>',
      title: 'New AI policy framework released',
      finalUrl: `${url}/canonical`,
    }));

    const result = await collect({
      sources: [browserSource],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(scrapeWithFirecrawl).toHaveBeenCalledWith(
      'https://www.example.gov.au/news/ai-policy-framework',
      { identity: 'declared', gate: expect.anything() },
    );
    expect(browserFetchImpl).toHaveBeenCalledWith(
      'https://www.example.gov.au/news',
      expect.anything(),
    );
    expect(browserFetchImpl).not.toHaveBeenCalledWith(
      'https://www.example.gov.au/news/ai-policy-framework',
      expect.anything(),
    );
    expect(result.errors).toEqual([]);
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
    expect(
      result.developments.map((development) => development.url),
    ).toContain('https://www.example.gov.au/news/ai-policy-framework');
    expect(
      result.developments.find((development) =>
        development.url.endsWith('/ai-policy-framework'),
      )?.verification.source.finalUrl,
    ).toBe(
      'https://www.example.gov.au/news/ai-policy-framework/canonical',
    );
  });

  it('falls through to the headless browser when Firecrawl cannot serve a candidate page', async () => {
    const browserSource: WatchSource = {
      ...HTML_SOURCE,
      fetchStrategy: 'browser',
    };
    const fetchImpl = fakeFetch({});
    const browserFetchImpl = fakeFetch({
      'https://www.example.gov.au/news': INDEX_HTML,
      'https://www.example.gov.au/news/ai-policy-framework':
        '<html><body><h1>New AI policy framework released</h1></body></html>',
      'https://www.example.gov.au/news/seen-before':
        '<html><body><h1>Existing AI governance standard update</h1></body></html>',
    });
    scrapeWithFirecrawl.mockResolvedValue({
      ok: false,
      reason: 'unavailable',
      detail: 'connection refused',
    });

    const result = await collect({
      sources: [browserSource],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(scrapeWithFirecrawl).toHaveBeenCalledWith(
      'https://www.example.gov.au/news/ai-policy-framework',
      { identity: 'declared', gate: expect.anything() },
    );
    expect(browserFetchImpl).toHaveBeenCalledWith(
      'https://www.example.gov.au/news/ai-policy-framework',
      expect.anything(),
    );
    expect(result.errors).toEqual([]);
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
  });

  it('does not process a Firecrawl candidate whose page links an image-only PDF', async () => {
    const browserSource: WatchSource = {
      ...HTML_SOURCE,
      fetchStrategy: 'browser',
    };
    const candidateUrl = 'https://www.example.gov.au/news/ai-policy-framework';
    const pdfUrl = 'https://www.example.gov.au/files/ai-policy-framework.pdf';
    const fetchImpl = fakeFetch({
      [pdfUrl]: {
        body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
        contentType: 'application/pdf',
      },
    });
    const browserFetchImpl = fakeFetch({
      'https://www.example.gov.au/news': INDEX_HTML,
    });
    scrapeWithFirecrawl.mockImplementation(async (url: string) => (url === HTML_SOURCE.url
      ? { ok: false, reason: 'unavailable', detail: 'index read by the browser' }
      : {
        ok: true,
        markdown: '# New AI policy framework released\n\nRead the AI policy framework.',
        rawHtml:
          '<html><body><main><h1>New AI policy framework released</h1><a href="/files/ai-policy-framework.pdf">AI policy framework (PDF)</a></main></body></html>',
        title: 'New AI policy framework released',
        finalUrl: url,
      }));

    const result = await collect({
      sources: [browserSource],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(
      result.developments.map((development) => development.url),
    ).not.toContain(candidateUrl);
    expect(result.state.seen[candidateUrl].status).not.toBe('processed');
    expect(fetchImpl).toHaveBeenCalledWith(pdfUrl, expect.anything());
  });

  it('retries a Firecrawl candidate in the browser when its linked document is refused over HTTP', async () => {
    const browserSource: WatchSource = {
      ...HTML_SOURCE,
      fetchStrategy: 'browser',
    };
    const candidateUrl = 'https://www.example.gov.au/news/ai-policy-framework';
    const pdfUrl = 'https://www.example.gov.au/files/ai-policy-framework.pdf';
    const fetchImpl = fakeFetch({ [pdfUrl]: 403 });
    const browserFetchImpl = fakeFetch({
      'https://www.example.gov.au/news': INDEX_HTML,
      [candidateUrl]:
        '<html><body><main><h1>New AI policy framework released</h1></main></body></html>',
    });
    scrapeWithFirecrawl.mockImplementation(async (url: string) => (url === HTML_SOURCE.url
      ? { ok: false, reason: 'unavailable', detail: 'index read by the browser' }
      : {
        ok: true,
        markdown: '# New AI policy framework released',
        rawHtml:
          '<html><body><main><h1>New AI policy framework released</h1><a href="/files/ai-policy-framework.pdf">AI policy framework (PDF)</a></main></body></html>',
        title: 'New AI policy framework released',
        finalUrl: url,
      }));

    await collect({
      sources: [browserSource],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(fetchImpl).toHaveBeenCalledWith(pdfUrl, expect.anything());
    expect(browserFetchImpl).toHaveBeenCalledWith(
      candidateUrl,
      expect.anything(),
    );
  });

  it('reads a browser-strategy index through Firecrawl before the headless browser', async () => {
    const browserFetchImpl = fakeFetch({});
    scrapeWithFirecrawl.mockImplementation(async (url: string) => ({
      ok: true,
      markdown: url === HTML_SOURCE.url ? '# News' : '# New AI policy framework released\n\nBody.',
      rawHtml: url === HTML_SOURCE.url ? INDEX_HTML : '<html><body><h1>New AI policy framework released</h1></body></html>',
      title: null,
      finalUrl: url,
    }));

    const result = await collect({
      sources: [{ ...HTML_SOURCE, fetchStrategy: 'browser' }],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({}),
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(scrapeWithFirecrawl).toHaveBeenCalledWith(HTML_SOURCE.url, {
      identity: 'declared',
      gate: expect.anything(),
    });
    expect(browserFetchImpl).not.toHaveBeenCalledWith(HTML_SOURCE.url, expect.anything());
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
    expect(result.developments.map((development) => development.url)).toContain(
      'https://www.example.gov.au/news/ai-policy-framework',
    );
  });

  it('reads a Firecrawl index that links a policy document', async () => {
    const indexWithDocument = INDEX_HTML.replace(
      '</main>',
      '<p><a href="/files/ai-policy-guidance.pdf">AI policy guidance (PDF)</a></p></main>',
    );
    expect(indexWithDocument).toContain('ai-policy-guidance.pdf');
    scrapeWithFirecrawl.mockImplementation(async (url: string) => ({
      ok: true,
      markdown: url === HTML_SOURCE.url ? '# News' : '# New AI policy framework released\n\nBody.',
      rawHtml: url === HTML_SOURCE.url ? indexWithDocument : '<html><body><h1>New AI policy framework released</h1></body></html>',
      title: null,
      finalUrl: url,
    }));

    const result = await collect({
      sources: [{ ...HTML_SOURCE, fetchStrategy: 'browser' }],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({}),
      browserFetchImpl: fakeFetch({}),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors).toEqual([]);
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
  });

  it('tries Firecrawl for an index the plain client cannot read, then the browser', async () => {
    const browserFetchImpl = fakeFetch({ [HTML_SOURCE.url]: INDEX_HTML });

    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [HTML_SOURCE.url]: 500 }),
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(scrapeWithFirecrawl).toHaveBeenCalledWith(HTML_SOURCE.url, expect.anything());
    expect(browserFetchImpl).toHaveBeenCalledWith(HTML_SOURCE.url, expect.anything());
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
  });

  it('never reads a document or feed index through Firecrawl', async () => {
    const browserFetchImpl = fakeFetch({
      [HTML_SOURCE.url]: '<html><body><main><h1>AI policy</h1><p>Government AI guidance.</p></main></body></html>',
    });

    await collect({
      sources: [{ ...HTML_SOURCE, kind: 'document', fetchStrategy: 'browser' }],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({}),
      browserFetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(scrapeWithFirecrawl).not.toHaveBeenCalledWith(HTML_SOURCE.url, expect.anything());
  });

  it('does not consult Firecrawl for default http-strategy sources', async () => {
    const fetchImpl = fakeFetch({
      'https://www.example.gov.au/news': INDEX_HTML,
      'https://www.example.gov.au/news/ai-policy-framework':
        '<html><body><h1>New AI policy framework released</h1></body></html>',
      'https://www.example.gov.au/news/seen-before':
        '<html><body><h1>Existing AI governance standard update</h1></body></html>',
    });

    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(scrapeWithFirecrawl).not.toHaveBeenCalled();
    expect(result.errors).toEqual([]);
  });

  describe('collector identity', () => {
    afterEach(() => vi.useRealTimers());
    const exemptSource: WatchSource = {
      ...WATCH_SOURCES.find(source => source.id === 'industry-ai-publications')!,
      kind: 'document',
    };

    async function runWithClock(source: WatchSource, iso: string) {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(iso));
      const browserFetchImpl = fakeFetch({
        [source.url]: source.kind === 'document'
          ? '<html><body><main><h1>AI policy</h1><p>Government AI guidance.</p></main></body></html>'
          : INDEX_HTML,
      });
      scrapeWithFirecrawl.mockImplementation(async (url: string) => ({
        ok: true,
        markdown: `# New AI policy framework released\n\nContent for ${url}.`,
        rawHtml: '<html><body><main><h1>New AI policy framework released</h1></main></body></html>',
        title: 'New AI policy framework released',
        finalUrl: url,
      }));
      const logs: string[] = [];
      const result = await collect({
        sources: [source],
        state: emptyWatchState(),
        existingDevelopments: [],
        fetchImpl: fakeFetch({}),
        browserFetchImpl,
        logger: (message) => logs.push(message),
        now: () => new Date(iso),
      });
      return { result, logs, browserFetchImpl };
    }

    function requestedIdentities(browserFetchImpl: typeof fetch): unknown[] {
      return (
        vi.mocked(browserFetchImpl).mock.calls as unknown as Array<
          [string, { collectorIdentity?: unknown } | undefined]
        >
      ).map(([, init]) => init?.collectorIdentity);
    }

    it('declares the Policai identity on every path for a source without an exception', async () => {
      const { result, browserFetchImpl } = await runWithClock(
        { ...HTML_SOURCE, fetchStrategy: 'browser' },
        '2026-10-07T00:00:00.000Z',
      );
      expect(requestedIdentities(browserFetchImpl)).toEqual(['declared']);
      for (const call of scrapeWithFirecrawl.mock.calls) {
        expect(call[1]).toEqual({ identity: 'declared', gate: expect.anything() });
      }
      expect(scrapeWithFirecrawl).toHaveBeenCalled();
      expect(
        result.meta.collector.sourceResults[0].identityException,
      ).toBeUndefined();
    });

    it('honours an identity exception before its exclusive until date', async () => {
      const { result, logs, browserFetchImpl } = await runWithClock(
        exemptSource,
        '2026-10-20T12:00:00.000Z',
      );
      expect(requestedIdentities(browserFetchImpl)).toEqual(['exempt']);
      expect(scrapeWithFirecrawl).not.toHaveBeenCalled();
      expect(result.meta.collector.sourceResults[0].identityException).toBe(
        'active',
      );
      expect(logs.join('\n')).toMatch(/identity exception until 2026-10-21/);
    });

    it('ignores an expired identity exception and records the expiry', async () => {
      const { result, logs, browserFetchImpl } = await runWithClock(
        exemptSource,
        '2026-10-22T00:00:00.000Z',
      );
      expect(requestedIdentities(browserFetchImpl)).toEqual(['declared']);
      expect(scrapeWithFirecrawl).not.toHaveBeenCalled();
      expect(result.meta.collector.sourceResults[0].identityException).toBe(
        'expired',
      );
      expect(logs.join('\n')).toMatch(
        /identity exception expired on 2026-10-21/,
      );
    });

    it('reports a refusal after expiry as an ordinary source failure', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-22T00:00:00.000Z'));
      const refusingBrowser = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if ((init as { collectorIdentity?: string } | undefined)?.collectorIdentity !== 'exempt') {
          throw new TypeError('page.goto: net::ERR_HTTP2_PROTOCOL_ERROR');
        }
        return new Response(INDEX_HTML, { status: 200 });
      }) as unknown as typeof fetch;
      const result = await collect({
        sources: [exemptSource],
        state: emptyWatchState(),
        existingDevelopments: [],
        fetchImpl: fakeFetch({}),
        browserFetchImpl: refusingBrowser,
        now: () => new Date('2026-10-22T00:00:00.000Z'),
      });
      const [sourceResult] = result.meta.collector.sourceResults;
      expect(sourceResult.status).toBe('error');
      expect(sourceResult.error).toMatch(/ERR_HTTP2_PROTOCOL_ERROR/);
      expect(sourceResult.identityException).toBe('expired');
    });
  });

  it('still reports failure when both retrievers fail', async () => {
    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ 'https://www.example.gov.au/news': 403 }),
      browserFetchImpl: fakeFetch({
        'https://www.example.gov.au/news': 403,
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors).toHaveLength(1);
    expect(result.meta.collector.sourceResults[0].status).toBe('error');
  });

  it('treats a valid but empty feed as successful coverage', async () => {
    const emptyFeed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>House Inquiries</title>
  <description>This feed contains new inquiries</description>
</channel></rss>`;

    const result = await collect({
      sources: [RSS_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/rss': {
          body: emptyFeed,
          contentType: 'application/rss+xml',
        },
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors).toEqual([]);
    expect(result.meta.collector.sourceResults[0].status).toBe('success');
    expect(result.developments).toEqual([]);
  });

  it('treats a valid empty feed as degraded when the source expects retained items', async () => {
    const emptyFeed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Current committee inquiries</title>
  <description>This feed should retain current inquiries</description>
</channel></rss>`;

    const result = await collect({
      sources: [{ ...RSS_SOURCE, minimumItemCount: 1 }],
      catalogSources: [{ ...RSS_SOURCE, minimumItemCount: 1 }],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/rss': {
          body: emptyFeed,
          contentType: 'application/rss+xml',
        },
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors).toEqual([
      'test-rss: Source returned no usable index or feed items',
    ]);
    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      itemCount: 0,
      candidateCount: 0,
    });
    expect(result.meta.collector.health).toBe('failed');
  });

  it('does not attempt the browser retriever when none is provided', async () => {
    const fetchImpl = fakeFetch({ 'https://www.example.gov.au/news': 403 });

    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      now: () => new Date('2026-07-10T00:00:00.000Z'),
    });

    expect(result.errors).toHaveLength(1);
    expect(result.meta.collector.sourceResults[0].status).toBe('error');
  });
});

describe('collect with a model relevance scorer', () => {
  // Same fixture as 'detects new items, skips seen URLs, and updates state'
  // above: one candidate ('seen-before') is already known and filtered out
  // during dedup, so exactly one surviving candidate reaches the scorer.
  const CANDIDATE_URL = 'https://www.example.gov.au/news/ai-policy-framework';

  function stateWithSeenBefore() {
    const state = emptyWatchState();
    state.seen['https://www.example.gov.au/news/seen-before'] = {
      firstSeenAt: '2026-06-01T00:00:00.000Z',
      sourceId: 'test-html',
    };
    return state;
  }

  function scorer(scores: Record<string, number>) {
    return vi.fn<RelevanceScorer>(
      async (items) =>
        new Map(
          items
            .filter((item) => item.id in scores)
            .map((item) => [item.id, scores[item.id]]),
        ),
    );
  }

  function collectWithOneCandidate(scoreRelevance?: RelevanceScorer) {
    return collect({
      sources: [HTML_SOURCE],
      state: stateWithSeenBefore(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        'https://www.example.gov.au/news': INDEX_HTML,
        [CANDIDATE_URL]:
          '<html><body><h1>New AI policy framework released</h1></body></html>',
      }),
      now: () => new Date('2026-07-10T00:00:00.000Z'),
      scoreRelevance,
    });
  }

  it('never marks a model-scored development as verified', async () => {
    const result = await collectWithOneCandidate(
      scorer({ [CANDIDATE_URL]: 0.99 }),
    );

    const development = result.developments.find(
      (d) => d.url === CANDIDATE_URL,
    );
    expect(development?.classification).toBe('ai');
    expect(development?.verification.status).not.toBe('verified');
  });

  it('scores the source once and records the model assessment', async () => {
    const scoreRelevance = scorer({ [CANDIDATE_URL]: 0.6 });
    const result = await collectWithOneCandidate(scoreRelevance);

    expect(scoreRelevance).toHaveBeenCalledTimes(1);
    expect(scoreRelevance.mock.calls[0][0]).toEqual([
      expect.objectContaining({ id: CANDIDATE_URL, sourceName: HTML_SOURCE.name }),
    ]);
    expect(
      result.developments.find((d) => d.url === CANDIDATE_URL),
    ).toMatchObject({
      classification: 'ai',
      relevanceScore: 0.6,
      assessment: { method: 'ai', promptVersion: CLEF_PROMPT_VERSION },
    });
  });

  it('dismisses an item the keyword rules would keep when the model says no', async () => {
    const result = await collectWithOneCandidate(
      scorer({ [CANDIDATE_URL]: 0.1 }),
    );

    expect(result.developments.map((d) => d.url)).not.toContain(CANDIDATE_URL);
    expect(result.state.seen[CANDIDATE_URL]).toMatchObject({
      status: 'dismissed',
    });
  });

  it('falls back to the keyword rules for an item the model did not score', async () => {
    const result = await collectWithOneCandidate(scorer({}));

    expect(
      result.developments.find((d) => d.url === CANDIDATE_URL)?.classification,
    ).toBe('heuristic');
  });

  it('caps a high model score for storage while still gating it for review', async () => {
    // The score does two jobs. 0.99 clears minScoreForReview (0.7), so the
    // item must reach the review queue, but the stored score never exceeds
    // MACHINE_CONFIDENCE_CAP, so it always reads as needs-review.
    const result = await collectWithOneCandidate(
      scorer({ [CANDIDATE_URL]: 0.99 }),
    );

    expect(
      result.developments.find((d) => d.url === CANDIDATE_URL)?.relevanceScore,
    ).toBeLessThanOrEqual(MACHINE_CONFIDENCE_CAP);
    const review = result.reviewCandidates.find(
      (r) => r.sourceUrl === CANDIDATE_URL,
    );
    expect(review).toBeDefined();
    expect(review?.analysis.relevanceScore).toBeLessThanOrEqual(
      MACHINE_CONFIDENCE_CAP,
    );
  });

  it.each([
    {
      kind: 'policy',
      tracked: {
        trackedPolicies: [
          buildPolicy({
            id: 'tracked-ai-path-policy',
            sourceUrl: DOCUMENT_SOURCE.url,
            verification: {
              status: 'verified',
              checkedAt: '2026-07-01T00:00:00.000Z',
              checkedBy: 'reviewer',
              method: 'manual',
              source: { url: DOCUMENT_SOURCE.url, contentHash: 'a'.repeat(64) },
            },
          }),
        ],
      },
      target: { targetPolicyId: 'tracked-ai-path-policy' },
    },
    {
      kind: 'timeline event',
      tracked: {
        trackedTimelineEvents: [
          buildTimelineEvent({
            id: 'tracked-ai-path-event',
            sourceUrl: DOCUMENT_SOURCE.url,
            verification: {
              status: 'verified',
              checkedAt: '2026-07-01T00:00:00.000Z',
              checkedBy: 'reviewer',
              method: 'manual',
              source: { url: DOCUMENT_SOURCE.url, contentHash: 'a'.repeat(64) },
            },
          }),
        ],
      },
      target: { targetTimelineEventId: 'tracked-ai-path-event' },
    },
  ])(
    'keeps a tracked $kind change detection editor-gated whatever the model says',
    async ({ tracked, target }) => {
      const scoreRelevance = vi.fn<RelevanceScorer>(
        async (items) => new Map(items.map((item) => [item.id, 0.1])),
      );

      const result = await collect({
        sources: [DOCUMENT_SOURCE],
        state: emptyWatchState(),
        existingDevelopments: [],
        trackedUrls: [DOCUMENT_SOURCE.url],
        ...tracked,
        fetchImpl: fakeFetch({
          [DOCUMENT_SOURCE.url]:
            '<html><body><main><h1>AI governance policy</h1><p>Changed since editorial verification.</p></main></body></html>',
        }),
        now: () => new Date('2026-07-10T00:00:00.000Z'),
        scoreRelevance,
      });

      expect(result.developments).toHaveLength(1);
      expect(result.developments[0]).toMatchObject({
        classification: 'heuristic',
        relevanceScore: 1,
        assessment: {
          method: 'heuristic',
          promptVersion: 'source-hash-change-v1',
        },
      });
      expect(result.reviewCandidates).toEqual([
        expect.objectContaining({
          ...target,
          analysis: expect.objectContaining({ relevanceScore: 1 }),
        }),
      ]);
      expect(scoreRelevance.mock.calls.flat(2)).toEqual([]);
    },
  );

  it('keeps the keyword rules when no scorer is configured', async () => {
    const result = await collectWithOneCandidate();

    expect(
      result.developments.find((d) => d.url === CANDIDATE_URL)?.classification,
    ).toBe('heuristic');
  });
});

describe('qualifiesForReview', () => {
  const capped = {
    isRelevant: true,
    relevanceScore: MACHINE_CONFIDENCE_CAP,
    classification: 'ai',
    tags: [],
    agencies: [],
    assessment: { method: 'ai', promptVersion: CLEF_PROMPT_VERSION },
  } satisfies Classification;

  it('stages a tracked change detection even when it is labelled ai and capped', () => {
    expect(
      qualifiesForReview(
        {
          ...capped,
          assessment: { method: 'ai', promptVersion: 'source-hash-change-v1' },
        },
        0.7,
      ),
    ).toBe(true);
  });

  it('gates a classifier detection on its uncapped confidence', () => {
    expect(qualifiesForReview({ ...capped, rawConfidence: 0.9 }, 0.7)).toBe(true);
    expect(qualifiesForReview({ ...capped, rawConfidence: 0.6 }, 0.7)).toBe(false);
    expect(qualifiesForReview(capped, 0.7)).toBe(false);
  });
});

describe('failure classes on source results', () => {
  const REFUSED_SOURCE: WatchSource = {
    ...RSS_SOURCE,
    id: 'test-refused',
    url: 'https://www.refused.gov.au/rss',
  };
  const SKIPPED_SOURCE: WatchSource = {
    ...RSS_SOURCE,
    id: 'test-skipped',
    url: 'https://www.example.gov.au/weekly-rss',
    schedule: 'weekly',
  };
  const now = () => new Date('2026-07-10T00:00:00.000Z');

  async function run() {
    const state = emptyWatchState();
    state.lastCheckedBySource[SKIPPED_SOURCE.id] = '2026-07-09T00:00:00.000Z';
    return collect({
      sources: [REFUSED_SOURCE, HTML_SOURCE, RSS_SOURCE, SKIPPED_SOURCE],
      state,
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [REFUSED_SOURCE.url]: 403,
        'https://www.example.gov.au/news/ai-policy-framework': 404,
        'https://www.example.gov.au/news/seen-before':
          '<html><body><h1>Existing AI governance standard update</h1></body></html>',
        'https://www.example.gov.au/news': INDEX_HTML,
        'https://www.example.gov.au/rss': RSS_XML,
        'https://www.example.gov.au/media/ai-assurance-consultation':
          '<html><body><h1>Consultation on AI assurance</h1></body></html>',
      }),
      now,
    });
  }

  it('records the class and URL of a refused index and a failing candidate', async () => {
    const result = await run();
    const rows = Object.fromEntries(
      result.meta.collector.sourceResults.map((row) => [row.sourceId, row]),
    );

    expect(rows['test-refused']).toMatchObject({
      status: 'error',
      error: 'test-refused: HTTP 403 at https://www.refused.gov.au/rss',
      failureClass: 'identity_refused',
      failedUrl: REFUSED_SOURCE.url,
    });
    expect(rows['test-html']).toMatchObject({
      status: 'error',
      error: 'test-html: 1 candidate retrieval failure',
      failureClass: 'not_found',
      failedUrl: 'https://www.example.gov.au/news/ai-policy-framework',
    });
    for (const id of ['test-rss', 'test-skipped']) {
      expect(rows[id]).not.toHaveProperty('failureClass');
      expect(rows[id]).not.toHaveProperty('failedUrl');
    }
  });

  it('leaves health, counts, error text and exit policy unchanged', async () => {
    const result = await run();
    const { collector } = result.meta;

    expect(result.errors).toEqual([
      'test-refused: HTTP 403 at https://www.refused.gov.au/rss',
      'test-html: 1 candidate retrieval failure',
    ]);
    expect(collector.lastRunErrors).toEqual(result.errors);
    expect({
      health: collector.health,
      dueSourceCount: collector.dueSourceCount,
      successfulSourceCount: collector.successfulSourceCount,
      failedSourceCount: collector.failedSourceCount,
      skippedSourceCount: collector.skippedSourceCount,
      successRate: collector.successRate,
    }).toEqual({
      health: 'failed',
      dueSourceCount: 3,
      successfulSourceCount: 1,
      failedSourceCount: 2,
      skippedSourceCount: 1,
      successRate: 0.333,
    });
    expect(result.meta.lastHealthyAt).toBeNull();
    expect(collectionRunFailed(collector.health, result.errors, false)).toBe(true);
  });

  const LINKING_SOURCE: WatchSource = {
    ...DOCUMENT_SOURCE,
    id: 'test-linking',
    url: 'https://www.example.gov.au/policy/ai',
    schedule: 'daily',
  };
  const REFUSED_PDF = 'https://www.finance.gov.au/files/ai-policy.pdf';
  const LINKING_PAGE = `<html><body><main><h1>AI policy</h1><p>Artificial intelligence policy framework.</p><a href="${REFUSED_PDF}">AI policy (PDF)</a></main></body></html>`;
  const html = (body: string) => ({ body, contentType: 'text/html' });

  it('names the host of a refused linked document', async () => {
    const result = await collect({
      sources: [LINKING_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [LINKING_SOURCE.url]: html(LINKING_PAGE), [REFUSED_PDF]: 403 }),
      now,
    });

    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      error: `test-linking: HTTP 403 at ${REFUSED_PDF}`,
      failureClass: 'identity_refused',
      failedUrl: REFUSED_PDF,
    });
  });

  const financeDecided = () =>
    createHostGate({
      hosts: {},
      refused: new Map([[hostOf(new URL(REFUSED_PDF)), 'finance-news']]),
      fetchRobots: async () => null,
      now: Date.now,
      sleep: async () => {},
    });
  const requestedHosts = (fetchImpl: typeof fetch) =>
    vi.mocked(fetchImpl).mock.calls.map(([input]) => new URL(String(input)).host);

  it('skips a linked document on a decided-refused host and succeeds', async () => {
    const fetchImpl = fakeFetch({ [LINKING_SOURCE.url]: html(LINKING_PAGE), [REFUSED_PDF]: 403 });
    const result = await collect({
      sources: [LINKING_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      hostGate: financeDecided(),
      now,
    });

    const row = result.meta.collector.sourceResults[0];
    expect(row).toMatchObject({
      status: 'success',
      skippedLinked: [{ url: REFUSED_PDF, because: 'decided_block', decidedBy: 'finance-news' }],
    });
    expect(row.failureClass).toBeUndefined();
    expect(result.errors).toEqual([]);
    expect(requestedHosts(fetchImpl)).not.toContain('www.finance.gov.au');
    expect(result.state.sourceSnapshots[LINKING_SOURCE.id]).toBeDefined();
    expect(validateCollectionMeta(result.meta).errors).toEqual([]);
  });

  it('skips a linked document robots.txt disallows and still watches the page', async () => {
    const fetchImpl = fakeFetch({ [LINKING_SOURCE.url]: html(LINKING_PAGE), [REFUSED_PDF]: html('unreachable') });
    const result = await collect({
      sources: [LINKING_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      hostGate: createHostGate({
        hosts: {},
        refused: new Map(),
        fetchRobots: async (origin) =>
          origin.includes('finance.gov.au')
            ? { status: 200, body: 'User-agent: *\nDisallow: /files/*.pdf$\n' }
            : { status: 404, body: '' },
        now: Date.now,
        sleep: async () => {},
      }),
      now,
    });

    const row = result.meta.collector.sourceResults[0];
    expect(row).toMatchObject({
      status: 'success',
      skippedLinked: [{ url: REFUSED_PDF, because: 'robots_disallowed' }],
    });
    expect(row.failureClass).toBeUndefined();
    expect(result.errors).toEqual([]);
    expect(vi.mocked(fetchImpl).mock.calls.map(([input]) => String(input))).not.toContain(REFUSED_PDF);
    expect(result.state.sourceSnapshots[LINKING_SOURCE.id]).toBeDefined();
    expect(validateCollectionMeta(result.meta).errors).toEqual([]);
  });

  it('skips a pending candidate on a decided-refused host without counting a failure', async () => {
    const refusedCandidate = 'https://www.finance.gov.au/news/ai-plan-released';
    const state = emptyWatchState();
    state.seen[refusedCandidate] = {
      firstSeenAt: '2026-07-09T00:00:00.000Z',
      sourceId: HTML_SOURCE.id,
      status: 'pending',
      candidate: { title: 'New AI plan released', url: refusedCandidate, text: 'AI plan' },
    };
    const fetchImpl = fakeFetch({
      [HTML_SOURCE.url]: INDEX_HTML,
      'https://www.example.gov.au/news/': html('<html><body><h1>New AI policy framework released</h1></body></html>'),
      [refusedCandidate]: 403,
    });
    const result = await collect({
      sources: [HTML_SOURCE],
      state,
      existingDevelopments: [],
      fetchImpl,
      hostGate: financeDecided(),
      now,
    });

    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'success',
      skippedLinked: [{ url: refusedCandidate, because: 'decided_block', decidedBy: 'finance-news' }],
    });
    expect(result.state.seen[refusedCandidate]?.status).toBe('failed');
    expect(requestedHosts(fetchImpl)).not.toContain('www.finance.gov.au');
  });

  it('names the host a cross-host redirect reached', async () => {
    const moved = 'https://www.other.gov.au/policy/ai';
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      String(input) === LINKING_SOURCE.url
        ? new Response(null, { status: 302, headers: { location: moved } })
        : new Response('no', { status: 403 }),
    ) as unknown as typeof fetch;

    const result = await collect({
      sources: [LINKING_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl,
      now,
    });

    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      failureClass: 'identity_refused',
      failedUrl: moved,
    });
  });

  it('names a linked document refused over Firecrawl and the browser', async () => {
    const browserSource: WatchSource = { ...HTML_SOURCE, fetchStrategy: 'browser' };
    scrapeWithFirecrawl.mockImplementation(async (url: string) => (url === HTML_SOURCE.url
      ? { ok: false, reason: 'unavailable', detail: 'index read by the browser' }
      : {
        ok: true,
        markdown: '# AI policy\n\nArtificial intelligence policy framework.',
        rawHtml: LINKING_PAGE,
        title: 'AI policy',
        finalUrl: url,
      }));

    const result = await collect({
      sources: [browserSource],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [REFUSED_PDF]: 403 }),
      browserFetchImpl: fakeFetch({
        'https://www.example.gov.au/news/': html(LINKING_PAGE),
        'https://www.example.gov.au/news': INDEX_HTML,
        [REFUSED_PDF]: 403,
      }),
      now,
    });

    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      failureClass: 'identity_refused',
      failedUrl: REFUSED_PDF,
    });
  });

  it('records the first failure when a pending candidate also fails', async () => {
    const state = emptyWatchState();
    const pendingUrl = 'https://www.refused.gov.au/media/ai-update';
    state.seen[pendingUrl] = {
      firstSeenAt: '2026-07-09T00:00:00.000Z',
      sourceId: REFUSED_SOURCE.id,
      status: 'pending',
      candidate: {
        title: 'Artificial intelligence governance update',
        url: pendingUrl,
        text: 'AI governance policy update',
      },
    };

    const result = await collect({
      sources: [REFUSED_SOURCE],
      state,
      existingDevelopments: [],
      fetchImpl: fakeFetch({ [REFUSED_SOURCE.url]: 403, [pendingUrl]: 404 }),
      now,
    });

    expect(result.meta.collector.sourceResults[0]).toMatchObject({
      error: expect.stringContaining('1 candidate retrieval failure'),
      failureClass: 'identity_refused',
      failedUrl: REFUSED_SOURCE.url,
    });
  });

  it('drops the query from a candidate URL used as failedUrl', async () => {
    const candidate = 'https://www.example.gov.au/news/ai-policy-framework?auth=secret';
    const result = await collect({
      sources: [HTML_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [HTML_SOURCE.url]: INDEX_HTML.replace('/news/ai-policy-framework', '/news/ai-policy-framework?auth=secret'),
        [candidate]: html('<html><body></body></html>'),
        'https://www.example.gov.au/news/seen-before':
          '<html><body><h1>Existing AI governance standard update</h1></body></html>',
      }),
      now,
    });

    const row = result.meta.collector.sourceResults[0];
    expect(row).toMatchObject({
      status: 'error',
      failedUrl: 'https://www.example.gov.au/news/ai-policy-framework',
    });
    expect(validateCollectionMeta(result.meta).errors).toEqual([]);
  });

  it('rebuilds failedUrl from a stored HTTP status lastError', async () => {
    const refusedPdf = 'https://www.finance.gov.au/files/a(1).pdf';
    const changedBody = {
      body: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]),
      contentType: 'application/pdf',
    };
    const initial = await collect({
      sources: [DOCUMENT_SOURCE],
      state: emptyWatchState(),
      existingDevelopments: [],
      fetchImpl: fakeFetch({
        [DOCUMENT_SOURCE.url]:
          '<html><body><main><h1>AI governance policy</h1><p>Version one.</p></main></body></html>',
      }),
      now: () => new Date('2026-07-01T00:00:00.000Z'),
    });
    const previousSnapshot = initial.state.sourceSnapshots[DOCUMENT_SOURCE.id];
    const trackedPolicy = buildPolicy({
      id: 'tracked-rebuild-failure-policy',
      sourceUrl: DOCUMENT_SOURCE.url,
      verification: {
        status: 'verified',
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: DOCUMENT_SOURCE.url,
          contentHash: previousSnapshot.contentHash,
        },
      },
    });
    const failedChange = await collect({
      sources: [DOCUMENT_SOURCE],
      state: initial.state,
      existingDevelopments: [],
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: changedBody }),
      now,
    });
    const failedVersionKey = Object.keys(failedChange.state.seen).find((key) =>
      key.includes('policai-change='),
    );
    expect(failedVersionKey).toBeDefined();
    failedChange.state.seen[failedVersionKey as string] = {
      ...failedChange.state.seen[failedVersionKey as string],
      status: 'failed',
      attempts: 5,
      lastError: `HTTP 404 at ${refusedPdf}`,
    };

    const exhausted = await collect({
      sources: [DOCUMENT_SOURCE],
      state: failedChange.state,
      existingDevelopments: failedChange.developments,
      trackedUrls: [DOCUMENT_SOURCE.url],
      trackedPolicies: [trackedPolicy],
      fetchImpl: fakeFetch({ [DOCUMENT_SOURCE.url]: changedBody }),
      now: () => new Date('2026-07-18T00:00:00.000Z'),
    });

    expect(exhausted.meta.collector.sourceResults[0]).toMatchObject({
      status: 'error',
      failureClass: 'not_found',
      failedUrl: refusedPdf,
    });
  });

  it('writes failureClass and failedUrl together or not at all', async () => {
    const result = await run();
    for (const row of result.meta.collector.sourceResults) {
      expect('failureClass' in row).toBe('failedUrl' in row);
      expect('failureClass' in row).toBe(row.status === 'error');
    }
  });
});
