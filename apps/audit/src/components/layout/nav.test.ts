import { describe, expect, it } from 'vitest';
import { isPathActive, MARKETING_NAV, WORKSPACE_NAV } from './nav';

describe('navigation model', () => {
  it('matches a section and its nested routes but not a sibling prefix', () => {
    expect(isPathActive('/pack', ['/pack', '/packs'])).toBe(true);
    expect(isPathActive('/packs/abc', ['/pack', '/packs'])).toBe(true);
    expect(isPathActive('/workspaces/123', ['/workspaces'])).toBe(true);
    expect(isPathActive('/packaging', ['/pack'])).toBe(false);
    expect(isPathActive('/', ['/demo'])).toBe(false);
  });

  it('keeps the marketing labels and routes the header links', () => {
    expect(MARKETING_NAV.map((item) => [item.href, item.label])).toEqual([
      ['/pack', 'Audit Packs'],
      ['/demo', 'Live Demo'],
      ['/pricing', 'Pricing'],
      ['/workspaces', 'Workspaces'],
    ]);
  });

  it('marks exactly one workspace item current on an assessment page', () => {
    const current = WORKSPACE_NAV.filter((item) =>
      isPathActive('/workspaces/00000000-0000-4000-8000-000000000101', item.matchPrefixes),
    );
    expect(current.map((item) => item.href)).toEqual(['/workspaces']);
  });
});
