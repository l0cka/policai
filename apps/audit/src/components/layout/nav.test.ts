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

  it('names every marketing page in sentence case, overview first', () => {
    expect(MARKETING_NAV.map((item) => [item.href, item.label])).toEqual([
      ['/', 'Overview'],
      ['/demo', 'Sample workspace'],
      ['/pack', 'Audit packs'],
      ['/pricing', 'Pricing'],
      ['/workspaces', 'Your workspaces'],
    ]);
  });

  it('marks overview current only on the home page', () => {
    const overview = MARKETING_NAV[0];
    expect(isPathActive('/', overview.matchPrefixes)).toBe(true);
    expect(isPathActive('/demo', overview.matchPrefixes)).toBe(false);
  });

  it('marks exactly one workspace item current on an assessment page', () => {
    const current = WORKSPACE_NAV.filter((item) =>
      isPathActive(
        '/workspaces/00000000-0000-4000-8000-000000000101',
        item.matchPrefixes,
        item.excludePrefixes,
      ),
    );
    expect(current.map((item) => item.href)).toEqual(['/workspaces']);
  });

  it('marks only API & MCP active on /workspaces/api-keys', () => {
    const current = WORKSPACE_NAV.filter((item) =>
      isPathActive('/workspaces/api-keys', item.matchPrefixes, item.excludePrefixes),
    );
    expect(current.map((item) => [item.href, item.label])).toEqual([
      ['/workspaces/api-keys', 'API & MCP'],
    ]);
  });
});
