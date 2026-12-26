import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAllowedSourceHost, sourceIdentityUrls, sourceUrlsEqual } from '@/lib/source-url';
import { buildManualDecision } from '@/test/factories';
import type { Policy } from '@/types';
import { WATCH_SOURCES, getAutomaticSources, refusedHosts } from './sources';
import { REFUSED_FROM_GITHUB } from './refused-from-github';
import { DIRECTORY_WATCH_SOURCES } from './sources-directory';

const STATE_LEGISLATION_SOURCES: Record<string, string> = {
  'vic-legislation-whats-new': 'vic',
  'qld-legislation-new': 'qld',
  'tas-legislation-statutory-rules': 'tas',
  'tas-legislation-acts': 'tas',
  'wa-legislation-as-made': 'wa',
  'wa-legislation-as-passed': 'wa',
};

const REGISTER_POLICIES = JSON.parse(
  readFileSync(join(process.cwd(), 'data', 'policies.json'), 'utf8'),
) as Policy[];

describe('WATCH_SOURCES', () => {
  it('uses unique source ids', () => {
    const ids = WATCH_SOURCES.map((source) => source.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('points every source at an allow-listed official HTTPS host', () => {
    for (const source of WATCH_SOURCES) {
      expect(isAllowedSourceHost(source.url), source.id).toBe(true);
    }
  });

  it('watches the register sourceUrl of every record it matches', () => {
    for (const source of getAutomaticSources()) {
      if (source.kind !== 'document') continue;
      for (const policy of REGISTER_POLICIES) {
        const identity = sourceIdentityUrls(
          policy.sourceUrl,
          policy.verification?.source,
        );
        if (!identity.some((url) => sourceUrlsEqual(url, source.url))) continue;
        expect(
          sourceUrlsEqual(policy.sourceUrl, source.url),
          `${source.id} watches an alias of ${policy.id}`,
        ).toBe(true);
      }
    }
  });

  it('watches the canonical NT AI Assurance Framework URL', () => {
    const source = WATCH_SOURCES.find(({ id }) => id === 'nt-ai-assurance');
    const policy = REGISTER_POLICIES.find(
      ({ id }) => id === 'nt-artificial-intelligence-assurance-framework',
    );
    expect(source?.fetchStrategy).toBe('browser');
    expect(policy).toBeDefined();
    expect(sourceUrlsEqual(source?.url ?? '', policy?.sourceUrl ?? '')).toBe(true);
  });

  it('watches the PM&C rapid review page outside /office-ai', () => {
    const source = WATCH_SOURCES.find(({ id }) => id === 'pmc-rapid-review-ai-cyber');
    const officeAi = WATCH_SOURCES.find(({ id }) => id === 'pmc-office-ai');
    expect(source).toBeDefined();
    expect(source?.kind).toBe('document');
    expect(source?.automation).toBe('automatic');
    expect(source?.enabled).toBe(true);
    expect(source?.fetchStrategy).toBe('browser');
    expect(source?.url).toBe(
      'https://www.pmc.gov.au/domestic-policy/rapid-review-australian-government-arrangements-ai-driven-cyber-incident',
    );
    expect(officeAi?.url).toBe('https://www.pmc.gov.au/domestic-policy/office-ai');
    expect(sourceUrlsEqual(source!.url, officeAi!.url)).toBe(false);
    expect(getAutomaticSources().map((s) => s.id)).toContain('pmc-rapid-review-ai-cyber');
  });

  it('watches the verified state legislation registers daily and automatically', () => {
    for (const [id, jurisdiction] of Object.entries(STATE_LEGISLATION_SOURCES)) {
      const source = WATCH_SOURCES.find((candidate) => candidate.id === id);
      expect(source, id).toBeDefined();
      expect(source?.jurisdiction).toBe(jurisdiction);
      expect(source?.category).toBe('government');
      expect(source?.schedule).toBe('daily');
      expect(source?.automation).toBe('automatic');
      expect(source?.enabled).toBe(true);
      expect(new URL(source!.url).hostname).toMatch(/^(www\.)?legislation\./);
    }
  });

  it('derives refused hosts from identity_refused decisions only', () => {
    const at = (id: string, url: string, automation: (typeof WATCH_SOURCES)[number]['automation']) => ({
      ...WATCH_SOURCES[0],
      id,
      url,
      automation,
    });
    const sources = [
      at('refused-first', 'https://refused.gov.au/a', buildManualDecision({ because: 'identity_refused' })),
      at('refused-second', 'https://refused.gov.au/b', buildManualDecision({ because: 'identity_refused' })),
      at('bot-blocked', 'https://walled.gov.au/', buildManualDecision({ because: 'bot_blocked' })),
      at('automatic', 'https://open.gov.au/', 'automatic'),
    ];
    expect(Object.fromEntries(refusedHosts(sources))).toEqual({ 'refused.gov.au': 'refused-first' });
  });

  it('skips an identity_refused source whose url does not parse', () => {
    const broken = {
      ...WATCH_SOURCES[0],
      id: 'broken-url',
      url: 'not-a-url',
      automation: buildManualDecision({ because: 'identity_refused' }),
    };
    expect(refusedHosts([broken]).size).toBe(0);
  });

  it('requests no host that refused the collector from GitHub', () => {
    const refused = WATCH_SOURCES.filter((source) => source.automation === REFUSED_FROM_GITHUB);
    expect(refused).toHaveLength(25);
    const hosts = new Set(refused.map((source) => new URL(source.url).hostname));
    expect(getAutomaticSources().filter((source) => hosts.has(new URL(source.url).hostname))).toEqual([]);
  });

  it('lets no source retrieve without the declared identity', () => {
    expect(
      WATCH_SOURCES.filter((source) => source.identityException).map((source) => source.id),
    ).toEqual([]);
  });

  it('admits every directory watch source with an admission date, weekly schedule, and registered body', () => {
    const bodies = JSON.parse(
      readFileSync(join(process.cwd(), 'data', 'bodies.json'), 'utf8'),
    ) as Array<{ id: string; hosts: string[] }>;
    const bodyHosts = new Map(bodies.map((body) => [body.id, new Set(body.hosts)]));
    expect(DIRECTORY_WATCH_SOURCES.length).toBeGreaterThan(100);
    for (const source of DIRECTORY_WATCH_SOURCES) {
      expect(source.admittedAt, source.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(source.schedule, source.id).toBe('weekly');
      expect(['automatic', REFUSED_FROM_GITHUB], source.id).toContain(source.automation);
      expect(source.enabled, source.id).toBe(true);
      const hosts = bodyHosts.get(source.bodyId);
      expect(hosts, `${source.id} body ${source.bodyId}`).toBeDefined();
      expect(hosts?.has(new URL(source.url).hostname.toLowerCase()), source.id).toBe(true);
    }
  });
});
