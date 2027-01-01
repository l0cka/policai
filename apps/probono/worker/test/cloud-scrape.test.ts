import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from '../src/cloud/bindings.js';
import { browserScraper, htmlToMarkdown } from '../src/cloud/scrape.js';
import { extractListingLinks } from '../src/lib/fetch-firecrawl.js';
import { publicFetch } from '../src/lib/public-fetch.js';

vi.mock('../src/lib/public-fetch.js', async (original) => ({
  ...(await original<typeof import('../src/lib/public-fetch.js')>()),
  publicFetch: vi.fn(),
}));

const BASE = 'https://example.org/news/';

describe('htmlToMarkdown', () => {
  it('keeps the heading of a card link as the listing title', () => {
    const html = `<a class="card" href="/news/prf-consultant?a=1&amp;b=2">
      <img src="x.png"><span>PRF News</span><div>August 27, 2026</div><h5>PRF seeking a consultant &amp; adviser</h5></a>`;
    expect(extractListingLinks(htmlToMarkdown(html, BASE), BASE, 'example\\.org/news/.+')).toEqual([
      {
        url: 'https://example.org/news/prf-consultant?a=1&b=2',
        title: 'PRF seeking a consultant & adviser',
        published_at: null,
        excerpt: null,
        title_from_slug: false,
      },
    ]);
  });

  it('keeps links whose address holds parentheses and drops non-web links', () => {
    const md = htmlToMarkdown(`<a href='/a_(b)'>One thing</a> <a href="mailto:x@example.org">Email us</a>`, BASE);
    expect(md).toBe('[One thing](https://example.org/a_%28b%29) Email us');
  });

  it('reads the main region without its navigation', () => {
    const html = `<nav><a href="/x">Menu</a></nav><main><nav>Crumbs</nav><h1>Grant round</h1><p>Closes 5 March.</p></main><footer>Foot</footer>`;
    expect(htmlToMarkdown(html, BASE, { mainOnly: true })).toBe('# Grant round\n Closes 5 March.');
  });
});

describe('browserScraper', () => {
  afterEach(() => vi.mocked(publicFetch).mockReset());

  const page = (html: string, status = 200, type = 'text/html') =>
    vi.mocked(publicFetch).mockResolvedValue(new Response(html, { status, headers: { 'content-type': type } }));
  const browser = (...answers: Response[]) => {
    const quickAction = vi.fn<Browser['quickAction']>();
    for (const answer of answers) quickAction.mockResolvedValueOnce(answer);
    return { quickAction };
  };
  const rendered = (html: string) => Response.json({ success: true, result: html });

  it('never opens the browser for a site that refuses the plain request', async () => {
    page('no', 403);
    const b = browser();
    await expect(browserScraper(b, 0)(BASE, { formats: ['markdown'] })).rejects.toThrow('page fetch 403');
    expect(b.quickAction).not.toHaveBeenCalled();
  });

  it('refuses a document that is not a web page', async () => {
    page('%PDF', 200, 'application/pdf');
    await expect(browserScraper(browser(), 0)(BASE, { formats: ['markdown'] })).rejects.toThrow('not a web page');
  });

  it('identifies itself to the site and retries a page that reloads itself', async () => {
    page('<p>plain</p>');
    const b = browser(new Response('{}', { status: 422 }), rendered('<p>rendered</p>'));
    const data = await browserScraper(b, 0)(BASE, { formats: ['markdown', 'rawHtml'] });
    expect(data).toEqual({
      markdown: 'rendered',
      rawHtml: '<p>rendered</p>',
      metadata: { sourceURL: BASE, url: BASE },
    });
    expect(b.quickAction.mock.calls.map(([, o]) => o.userAgent)).toEqual(Array(2).fill('Policai/1.0 (+policai.org)'));
  });

  it('leaves the site menu out of a listing', async () => {
    page('');
    const html = '<nav><a href="/news/about-our-centre">About our centre</a></nav><a href="/news/real-story">A real story</a>';
    const { markdown } = await browserScraper(browser(rendered(html)), 0)(BASE, { formats: ['markdown'] });
    expect(extractListingLinks(markdown!, BASE, '/news/.+').map((i) => i.title)).toEqual(['A real story']);
  });

  it('falls back to the plain page when the browser fails twice', async () => {
    page('<p>plain</p>');
    const b = browser(new Response('{}', { status: 429 }), new Response('{}', { status: 429 }));
    expect((await browserScraper(b, 0)(BASE, { formats: ['markdown'] })).markdown).toBe('plain');
  });
});
