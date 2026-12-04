/* @vitest-environment node */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { GUIDE_SLUGS } from '@/lib/guides';
import { GET, dynamic, revalidate } from './route';

const APP_DIR = join(process.cwd(), 'src', 'app');
const ALLOWED_HOSTS = new Set(['policai.org', 'a2j.policai.org', 'audit.policai.org']);
const WEBMCP_TOOL_NAMES = [
  'search_policies',
  'get_policy',
  'search_court_requirements',
  'list_developments',
  'find_rules',
  'search_clauses',
];

async function llmsTxt(): Promise<{ status: number; headers: Headers; text: string }> {
  const response = await GET();
  return { status: response.status, headers: response.headers, text: await response.text() };
}

function advertisedUrls(text: string): string[] {
  return text.match(/https?:\/\/\S+/g) ?? [];
}

function policaiPaths(text: string): string[] {
  return [
    ...new Set(
      advertisedUrls(text)
        .filter((url) => url.startsWith('https://policai.org/'))
        .map((url) => {
          const withoutQuery = url.replace(/\?.*$/, '');
          const pathname = decodeURIComponent(new URL(withoutQuery).pathname).replace(
            /\/$/,
            '',
          );
          return pathname.replaceAll('{id}', '[id]');
        }),
    ),
  ];
}

function routeFileExists(pathname: string): boolean {
  const base = join(APP_DIR, pathname);
  return (
    existsSync(join(base, 'route.ts')) ||
    existsSync(join(base, 'page.tsx')) ||
    existsSync(join(base, 'page.ts'))
  );
}

describe('/llms.txt', () => {
  it('serves the agent discovery index with a cacheable plain-text envelope', async () => {
    const { status, headers, text } = await llmsTxt();
    expect(status).toBe(200);
    expect(headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(headers.get('Cache-Control')).toBe('public, max-age=3600');
    expect(dynamic).toBe('force-static');
    expect(revalidate).toBe(3600);
    expect(text.startsWith('# Policai — Australian AI Policy Register')).toBe(true);
  });

  it('carries the general-information disclaimer', async () => {
    const { text } = await llmsTxt();
    expect(text).toContain('General information only; not legal advice.');
  });

  it('advertises only https URLs on policai hosts', async () => {
    const { text } = await llmsTxt();
    const urls = advertisedUrls(text);
    expect(urls.length).toBeGreaterThan(10);
    for (const url of urls) {
      const host = /^https:\/\/([^/\s)>,]+)/.exec(url)?.[1];
      expect(host, `non-https or unparseable URL: ${url}`).toBeTruthy();
      expect(ALLOWED_HOSTS.has(host as string), `unexpected host in ${url}`).toBe(true);
    }
  });

  it('resolves every advertised policai.org endpoint to a real route or page', async () => {
    const { text } = await llmsTxt();
    const paths = policaiPaths(text);
    expect(paths).toContain('/api/search/clauses');
    expect(paths).toContain('/api/chunks/manifest');
    expect(paths).toContain('/api/policies/[id]/chunks');
    expect(paths).toContain('/api/policies/[id]/markdown');
    expect(paths).toContain('/data/audit-catalog.json');
    expect(paths).toContain('/feed.xml');
    expect(paths).toContain('/analysis/feed.xml');
    expect(paths).toContain('/guides');
    for (const path of paths) {
      expect(routeFileExists(path), `advertised endpoint has no implementation: ${path}`).toBe(
        true,
      );
    }
  });

  it('documents both licence reproduction tiers with the excerpt cap', async () => {
    const { text } = await llmsTxt();
    expect(text).toContain('reproductionTier:');
    expect(text).toContain('verbatim_full:');
    expect(text).toContain('pinpoint_excerpt:');
    expect(text).toContain('<=300-character');
    expect(text).toContain('SHA-256');
  });

  it('lists every published sector guide slug', async () => {
    const { text } = await llmsTxt();
    for (const slug of GUIDE_SLUGS) {
      expect(text).toContain(slug);
    }
  });

  it('advertises the companion suite surfaces', async () => {
    const { text } = await llmsTxt();
    expect(text).toContain('https://a2j.policai.org');
    expect(text).toContain('https://a2j.policai.org/mcp');
    expect(text).toContain('https://a2j.policai.org/this-week');
    expect(text).toContain('https://audit.policai.org');
    expect(text).toContain('https://audit.policai.org/pack');
  });

  it('lists the six browser WebMCP tools by name', async () => {
    const { text } = await llmsTxt();
    expect(text).toContain('Browser WebMCP tools (6):');
    for (const name of WEBMCP_TOOL_NAMES) {
      expect(text).toContain(name);
    }
  });
});