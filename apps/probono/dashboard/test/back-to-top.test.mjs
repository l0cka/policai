import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const readApp = (file) => readFile(new URL(`../app/${file}`, import.meta.url), 'utf8');

describe('BackToTop accessibility parity', () => {
  it('scroll behaviour honours prefers-reduced-motion', async () => {
    const source = await readApp('back-to-top.tsx');
    assert.match(source, /window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches \? 'auto' : 'smooth'/);
    assert.match(source, /window\.scrollTo\(\{ top: 0, behavior: smoothScrollBehavior\(\) \}\)/);
    assert.doesNotMatch(source, /behavior: 'smooth'/);
  });

  it('returns focus to main content before scrolling to the top', async () => {
    const source = await readApp('back-to-top.tsx');
    assert.match(
      source,
      /document\.getElementById\('main-content'\)\?\.focus\(\{ preventScroll: true \}\);\s*window\.scrollTo/,
    );
  });

  it('main content is programmatically focusable', async () => {
    const layout = await readApp('layout.tsx');
    assert.match(layout, /<main id="main-content" tabIndex=\{-1\}>/);
  });

  it('is hidden in the print view', async () => {
    const source = await readApp('back-to-top.tsx');
    assert.match(source, /data-print-hidden/);
    const css = await readApp('globals.css');
    const printBlock = css.match(/@media print \{[\s\S]*?\n\}/);
    assert.ok(printBlock, 'globals.css keeps an @media print block');
    assert.match(printBlock[0], /\[data-print-hidden\]/);
    assert.match(printBlock[0], /display: none/);
  });

  it('keeps the passive scroll listener and the 300px threshold', async () => {
    const source = await readApp('back-to-top.tsx');
    assert.match(source, /window\.scrollY > SHOW_AFTER_PX/);
    assert.match(source, /addEventListener\('scroll', update, \{ passive: true \}\)/);
  });
});