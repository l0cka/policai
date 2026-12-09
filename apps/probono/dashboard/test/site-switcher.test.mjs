import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (file) => readFile(new URL(`../app/${file}`, import.meta.url), 'utf8');

describe('site switcher', () => {
  it('names the three Policai sites in order with A2J current', async () => {
    const nav = await read('nav.tsx');
    assert.match(nav, /aria-label="Policai sites"/);
    const sites = [...nav.matchAll(/\['(https:\/\/[^']+)', '([^']+)'(?:, 'current')?\]/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(sites, [
      ['https://policai.org', 'Register'],
      ['https://a2j.policai.org', 'A2J'],
      ['https://audit.policai.org', 'Audit'],
    ]);
    assert.match(nav, /\['https:\/\/a2j\.policai\.org', 'A2J', 'current'\]/);
    assert.match(nav, /aria-current=\{current \? 'true' : undefined\}/);
    assert.match(nav, /Register: 'Public AI rules register'/);
    assert.match(nav, /A2J: 'Access to justice radar'/);
    assert.match(nav, /Audit: 'Private audit packs & workspaces'/);
    assert.match(nav, /title=\{SITE_DESCRIPTORS\[label\]\}/);
  });

  it('sits under the wordmark in the sidebar and at the top of the phone menu', async () => {
    const nav = await read('nav.tsx');
    assert.match(nav, /<Brand \/>\s*<SiteSwitcher \/>/);
    assert.match(nav, /id="mobile-navigation"[^>]*>\s*<SiteSwitcher \/>/);
  });

  it('replaces the outbound register link', async () => {
    const nav = await read('nav.tsx');
    assert.doesNotMatch(nav, /Policai register/);
    const layout = await read('layout.tsx');
    assert.doesNotMatch(layout, /\['https:\/\/policai\.org', 'Policai'\]/);
  });

  it('draws the track, segment and current fill from the brief', async () => {
    const css = await read('globals.css');
    const rule = (selector) => css.match(new RegExp(`\\n${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';
    assert.match(rule('.site-switcher'), /padding: 2px;[\s\S]*border-radius: 8px;/);
    assert.match(rule('.site-switcher a'), /height: 30px;[\s\S]*border-radius: 6px;[\s\S]*font-weight: 500;/);
    assert.match(rule(".site-switcher a[aria-current='true']"), /background: var\(--background\)/);
    assert.match(css, /@media \(pointer: coarse\) \{[^}]*\.site-switcher a,/);
  });
});

describe('footer from 1024px', () => {
  it('hides the groups the sidebar already lists', async () => {
    const layout = await read('layout.tsx');
    assert.match(layout, /label: 'Radar', inSidebar: true/);
    assert.match(layout, /label: 'Reference', inSidebar: true/);
    assert.doesNotMatch(layout, /label: 'About', inSidebar/);
    const css = await read('globals.css');
    assert.match(css, /@media \(min-width: 1024px\) \{[\s\S]*?\.footer-groups > \.footer-in-sidebar \{\s*display: none;/);
  });
});
