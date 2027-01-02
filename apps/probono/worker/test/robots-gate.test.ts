import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RobotsDisallowedError, robotsGate } from '../src/cloud/robots-gate.js';
import { publicFetch, urlGate } from '../src/lib/public-fetch.js';
import { parseRobots } from '../src/lib/robots.js';

const open = { isBlocked: () => false };
const rules = (body: string) => parseRobots(body, 'Policai');
let server: http.Server | undefined;
afterEach(() => void server?.close());

async function serve(handler: http.RequestListener): Promise<string> {
  server = http.createServer(handler).listen(0, '127.0.0.1');
  await new Promise((resolve) => server!.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('robotsGate', () => {
  it('refuses a disallowed URL and reads each host once', async () => {
    const read = vi.fn(async () => rules('User-agent: *\nDisallow: /private/'));
    const gate = robotsGate(read);
    await Promise.all([gate(new URL('https://example.org/a')), gate(new URL('https://example.org/b'))]);
    await expect(gate(new URL('https://example.org/private/x'))).rejects.toThrow(RobotsDisallowedError);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('follows the Policai group over the general one', async () => {
    const gate = robotsGate(async () => rules('User-agent: *\nDisallow:\n\nUser-agent: Policai\nDisallow: /'));
    await expect(gate(new URL('https://example.org/'))).rejects.toThrow('disallowed by robots.txt for Policai');
  });

  it('allows when robots.txt cannot be read', async () => {
    // The default reader refuses a private address, which counts as unreachable.
    vi.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
    await expect(robotsGate()(new URL('http://127.0.0.1:9/'))).resolves.toBeUndefined();
  });

  it('never sends a disallowed request, including after a redirect', async () => {
    const seen: string[] = [];
    const base = await serve((req, res) => {
      seen.push(req.url!);
      if (req.url === '/start') res.writeHead(302, { location: '/private/x' });
      res.end('ok');
    });
    const gate = robotsGate(async () => rules('User-agent: *\nDisallow: /private/'));
    const get = (path: string) => urlGate.run(gate, () => publicFetch(base + path, {}, open));
    await expect(get('/private/y')).rejects.toThrow(RobotsDisallowedError);
    await expect(get('/start')).rejects.toThrow(RobotsDisallowedError);
    expect(seen).toEqual(['/start']);
  });
});
