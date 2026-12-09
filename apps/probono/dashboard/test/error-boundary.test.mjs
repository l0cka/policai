import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const readApp = (file) => readFile(new URL(`../app/${file}`, import.meta.url), 'utf8');

describe('A2J route error boundary', () => {
  it('is a client component using the dashboard page-bar idiom', async () => {
    const source = await readApp('error.tsx');
    assert.ok(source.startsWith("'use client';"));
    assert.match(source, /<header className="page-bar">/);
    assert.match(source, /className="page-bar-title"/);
    assert.match(source, /className="page-count"/);
    assert.match(source, /className="page-intro"/);
    assert.match(source, /className="button"/);
  });

  it('announces the swap and focuses the heading on mount', async () => {
    const source = await readApp('error.tsx');
    assert.match(source, /<div role="alert">/);
    assert.match(source, /<h1 ref=\{headingRef\} tabIndex=\{-1\}>/);
    assert.match(
      source,
      /useEffect\(\(\) => \{\s*headingRef\.current\?\.focus\(\);\s*\}, \[\]\);/,
    );
  });

  it('offers a retry that resets the boundary and a link home', async () => {
    const source = await readApp('error.tsx');
    assert.match(
      source,
      /<button type="button" className="button" onClick=\{reset\}>\s*Try again\s*<\/button>/,
    );
    assert.match(source, /<Link href="\/" className="button">\s*Return to the feed\s*<\/Link>/);
  });

  it('never renders the thrown value', async () => {
    const source = await readApp('error.tsx');
    assert.doesNotMatch(source, /error\.message/);
    assert.doesNotMatch(source, /error\.stack/);
    assert.doesNotMatch(source, /error\.digest/);
    assert.doesNotMatch(source, /\{error\}/);
    assert.doesNotMatch(source, /String\(error\)/);
  });
});