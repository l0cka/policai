// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { warm } from '../../ops/edge-warmer/worker.mjs';

const sitemap = (...paths: string[]) =>
  `<urlset>${paths.map((path) => `<url><loc>https://policai.org${path}</loc></url>`).join('')}</urlset>`;

function stubSite(xml: string, page: (url: string) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string) =>
    url.endsWith('/sitemap.xml') ? new Response(xml) : page(url));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const cached = (status: string) =>
  new Response('page', { headers: { 'cf-cache-status': status, 'cf-ray': 'abc123-SYD' } });

describe('edge warmer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads every sitemap page once and counts the cache results', async () => {
    const paths = Array.from({ length: 20 }, (_, i) => `/policies/p${i}`);
    const fetchMock = stubSite(sitemap(...paths), (url) => cached(url.endsWith('p0') ? 'MISS' : 'HIT'));
    expect(await warm()).toEqual({ pages: 20, hit: 19, miss: 1, other: 0, locations: ['SYD'], failed: [] });
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual(
      ['/sitemap.xml', ...paths].map((path) => `https://policai.org${path}`).sort(),
    );
  });

  it('never opens more than six connections at once', async () => {
    let open = 0;
    let most = 0;
    stubSite(sitemap(...Array.from({ length: 30 }, (_, i) => `/p${i}`)), async () => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open--;
      return cached('HIT');
    });
    await warm();
    expect(most).toBe(6);
  });

  it('keeps going past a broken page, then reports the run as failed', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    stubSite(sitemap('/a', '/b', '/c'), (url) =>
      url.endsWith('/b') ? new Response('', { status: 500 }) : cached('HIT'));
    const response = await worker.fetch();
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ hit: 2, failed: ['https://policai.org/b: status 500'] });
  });

  it('fails when the sitemap is missing, empty or lists other sites', async () => {
    stubSite('<loc>https://example.com/</loc>', () => cached('HIT'));
    await expect(warm()).rejects.toThrow('lists no pages');
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    await expect(warm()).rejects.toThrow('sitemap answered 503');
  });

  it('runs the cron through the SELF binding and surfaces a failed run', async () => {
    const run = vi.fn(async () => new Response('', { status: 200 }));
    await worker.scheduled({}, { SELF: { fetch: run } });
    expect(run).toHaveBeenCalledOnce();
    run.mockResolvedValue(new Response('', { status: 500 }));
    await expect(worker.scheduled({}, { SELF: { fetch: run } })).rejects.toThrow('answered 500');
  });
});
