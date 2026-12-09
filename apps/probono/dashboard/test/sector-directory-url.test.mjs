import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  EMPTY_SECTOR_STATE,
  parseSectorDirectoryState,
  sectorDirectoryUrlFromState,
} from '../lib/sector-directory-url.ts';

const BASE = 'https://a2j.policai.org/sector';

describe('sector directory URL state', () => {
  it('hydrates valid filters and falls back to defaults on invalid values', () => {
    assert.deepEqual(parseSectorDirectoryState({ q: ' clc ', j: 'NSW', tier: 'clc', monitored: '1' }), {
      q: 'clc',
      jurisdiction: 'NSW',
      tier: 'clc',
      onlyMonitored: true,
    });
    assert.deepEqual(parseSectorDirectoryState({ q: '', j: 'nope', tier: '__proto__', monitored: 'yes' }), {
      ...EMPTY_SECTOR_STATE,
    });
    assert.deepEqual(parseSectorDirectoryState({ q: ['first', 'second'] }), {
      ...EMPTY_SECTOR_STATE,
      q: 'first',
    });
    assert.deepEqual(parseSectorDirectoryState({}), EMPTY_SECTOR_STATE);
  });

  it('serialises only non-default filters and omits them when unfiltered', () => {
    assert.equal(new URL(sectorDirectoryUrlFromState(BASE, EMPTY_SECTOR_STATE), BASE).search, '');
    assert.equal(
      new URL(
        sectorDirectoryUrlFromState(BASE, {
          q: 'women',
          jurisdiction: 'VIC',
          tier: 'fvpls',
          onlyMonitored: true,
        }),
        BASE,
      ).search,
      '?q=women&j=VIC&tier=fvpls&monitored=1',
    );
    assert.equal(
      new URL(
        sectorDirectoryUrlFromState(BASE, { ...EMPTY_SECTOR_STATE, onlyMonitored: true }),
        BASE,
      ).search,
      '?monitored=1',
    );
  });

  it('round-trips a filtered state through serialise and parse', () => {
    const state = { q: 'referral', jurisdiction: 'WA', tier: 'legal_aid', onlyMonitored: false };
    const url = new URL(sectorDirectoryUrlFromState(BASE, state), BASE);
    assert.deepEqual(parseSectorDirectoryState(Object.fromEntries(url.searchParams)), state);
  });

  it('preserves unrelated query params and the hash when filters change', () => {
    const url = new URL(
      sectorDirectoryUrlFromState(`${BASE}?utm_source=newsletter&j=NSW&q=clc#results`, {
        ...EMPTY_SECTOR_STATE,
        q: 'legal aid',
        jurisdiction: 'VIC',
      }),
      BASE,
    );
    assert.equal(url.pathname, '/sector');
    assert.equal(url.hash, '#results');
    assert.equal(url.searchParams.get('utm_source'), 'newsletter');
    assert.equal(url.searchParams.get('q'), 'legal aid');
    assert.equal(url.searchParams.get('j'), 'VIC');

    const cleared = new URL(
      sectorDirectoryUrlFromState(
        `${BASE}?utm_source=newsletter&q=clc&j=NSW&tier=clc&monitored=1`,
        EMPTY_SECTOR_STATE,
      ),
      BASE,
    );
    assert.equal(cleared.searchParams.get('utm_source'), 'newsletter');
    assert.equal(cleared.searchParams.has('q'), false);
    assert.equal(cleared.searchParams.has('j'), false);
    assert.equal(cleared.searchParams.has('tier'), false);
    assert.equal(cleared.searchParams.has('monitored'), false);
  });

  it('keeps multi-word queries intact and trims only on URL read', () => {
    const typed = new URL(
      sectorDirectoryUrlFromState(BASE, { ...EMPTY_SECTOR_STATE, q: 'legal ' }),
      BASE,
    );
    assert.equal(typed.searchParams.get('q'), 'legal ');
    assert.deepEqual(parseSectorDirectoryState(Object.fromEntries(typed.searchParams)), {
      ...EMPTY_SECTOR_STATE,
      q: 'legal',
    });

    const full = new URL(
      sectorDirectoryUrlFromState(BASE, { ...EMPTY_SECTOR_STATE, q: 'family law' }),
      BASE,
    );
    assert.equal(full.searchParams.get('q'), 'family law');
    assert.deepEqual(parseSectorDirectoryState(Object.fromEntries(full.searchParams)), {
      ...EMPTY_SECTOR_STATE,
      q: 'family law',
    });
  });
});

describe('sector directory component URL wiring', () => {
  const readComponent = () =>
    readFile(new URL('../app/sector-directory.tsx', import.meta.url), 'utf8');

  it('search input keeps a local draft so typed trailing spaces survive the trimmed URL read', async () => {
    const source = await readComponent();
    assert.match(source, /const searchValue = draftQ\.trim\(\) === q \? draftQ : q;/);
    assert.match(source, /value=\{searchValue\}/);
    assert.match(source, /setDraftQ\(e\.target\.value\);\s*update\(\{ q: e\.target\.value \}\);/);
    assert.doesNotMatch(source, /value=\{q\}/);
  });

  it('updates only the four filter keys and preserves Next.js history state', async () => {
    const source = await readComponent();
    assert.match(
      source,
      /sectorDirectoryUrlFromState\(window\.location\.href, next\)/,
    );
    assert.match(source, /replaceState\(\s*window\.history\.state/);
    assert.doesNotMatch(source, /url\.search = /);
    assert.doesNotMatch(source, /searchParams\.delete\(/);
  });
});