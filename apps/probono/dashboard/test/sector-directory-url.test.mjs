import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_SECTOR_STATE,
  parseSectorDirectoryState,
  sectorDirectoryHref,
} from '../lib/sector-directory-url.ts';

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

  it('serialises only non-default filters and omits the query string when unfiltered', () => {
    assert.equal(sectorDirectoryHref(EMPTY_SECTOR_STATE), '');
    assert.equal(
      sectorDirectoryHref({ q: 'women', jurisdiction: 'VIC', tier: 'fvpls', onlyMonitored: true }),
      '?q=women&j=VIC&tier=fvpls&monitored=1',
    );
    assert.equal(sectorDirectoryHref({ ...EMPTY_SECTOR_STATE, onlyMonitored: true }), '?monitored=1');
  });

  it('round-trips a filtered state through parse and serialise', () => {
    const state = { q: 'referral', jurisdiction: 'WA', tier: 'legal_aid', onlyMonitored: false };
    const href = sectorDirectoryHref(state);
    const params = new URLSearchParams(href);
    assert.deepEqual(parseSectorDirectoryState(Object.fromEntries(params)), state);
  });
});