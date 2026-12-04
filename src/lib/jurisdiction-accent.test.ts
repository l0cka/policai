import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { JURISDICTION_NAMES } from '@/types';
import { jurisdictionAccent, jurisdictionRailStyle } from './jurisdiction-accent';

const css = fs
  .readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const jurisdictions = Object.keys(JURISDICTION_NAMES);

describe('jurisdictionAccent', () => {
  it.each(jurisdictions)('maps %s to its livery variable', (jurisdiction) => {
    expect(jurisdictionAccent(jurisdiction)).toBe(`var(--jd-${jurisdiction})`);
  });

  it.each(['nz', '', 'NSW', 'nsw ', ' nsw', 'federal ', 'undefined', 'null'])(
    'falls back to the muted foreground for %j',
    (input) => {
      expect(jurisdictionAccent(input)).toBe('var(--muted-foreground)');
    },
  );

  it('declares every jurisdiction variable in globals.css', () => {
    for (const jurisdiction of jurisdictions) {
      expect(css).toMatch(new RegExp(`--jd-${jurisdiction}\\s*:`));
    }
  });
});

describe('jurisdictionRailStyle', () => {
  it('sets the rail colour to the jurisdiction accent', () => {
    expect(jurisdictionRailStyle('qld')).toEqual({
      '--rail-color': 'var(--jd-qld)',
    });
  });

  it('sets the rail colour to the muted fallback for unknown jurisdictions', () => {
    expect(jurisdictionRailStyle('nz')).toEqual({
      '--rail-color': 'var(--muted-foreground)',
    });
  });
});