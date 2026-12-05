import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const readApp = (file) => readFile(new URL(`../app/${file}`, import.meta.url), 'utf8');

describe('search shortcut hook', () => {
  it('only acts on a bare slash keypress', async () => {
    const source = await readApp('search-shortcut.ts');
    assert.match(
      source,
      /event\.key !== '\/' \|\| event\.ctrlKey \|\| event\.metaKey \|\| event\.altKey/,
    );
    assert.match(source, /event\.isComposing/);
  });

  it('skips editable targets, contenteditable regions and open dialogs', async () => {
    const source = await readApp('search-shortcut.ts');
    assert.match(source, /target\.closest\('\[contenteditable\]'\)/);
    assert.match(source, /\['INPUT', 'TEXTAREA', 'SELECT'\]\.includes\(target\.tagName\)/);
    assert.match(source, /target\.closest\('\[role="dialog"\]'\)/);
  });

  it('focuses the connected input and swallows the typed slash', async () => {
    const source = await readApp('search-shortcut.ts');
    assert.match(source, /if \(!input\?\.isConnected\) return;/);
    assert.match(source, /event\.preventDefault\(\);\s*input\.focus\(\);/);
    assert.match(source, /window\.addEventListener\('keydown', handleKeyDown\)/);
    assert.match(source, /window\.removeEventListener\('keydown', handleKeyDown\)/);
  });
});

describe('radar search shortcut wiring', () => {
  it('keeps the search form a server component wrapping only the input', async () => {
    const controls = await readApp('radar-controls.tsx');
    assert.doesNotMatch(controls, /^'use client';/);
    assert.match(controls, /import \{ RadarSearchInput \} from '\.\/radar-search-input';/);
    assert.match(
      controls,
      /<RadarSearchInput key=\{state\.q \?\? ''\} id=\{copy\.id\} defaultValue=\{state\.q \?\? ''\} \/>/,
    );
    assert.doesNotMatch(controls, /<input key=\{state\.q/);
  });

  it('the input wrapper is a client component bound to the shortcut hook', async () => {
    const wrapper = await readApp('radar-search-input.tsx');
    assert.match(wrapper, /^'use client';/);
    assert.match(wrapper, /const inputRef = useRef<HTMLInputElement>\(null\);/);
    assert.match(wrapper, /useSearchShortcut\(inputRef\);/);
    assert.match(wrapper, /ref=\{inputRef\}/);
    assert.match(wrapper, /name="q"/);
    assert.match(wrapper, /type="search"/);
    assert.match(wrapper, /defaultValue=\{defaultValue\}/);
  });
});

describe('sector directory clear and escape', () => {
  const readComponent = () => readApp('sector-directory.tsx');

  it('focuses the directory search with the slash shortcut', async () => {
    const source = await readComponent();
    assert.match(source, /const searchInputRef = useRef<HTMLInputElement>\(null\);/);
    assert.match(source, /useSearchShortcut\(searchInputRef\);/);
    assert.match(source, /ref=\{searchInputRef\}/);
  });

  it('Escape clears a non-empty query and keeps focus in the input', async () => {
    const source = await readComponent();
    assert.match(source, /if \(e\.key !== 'Escape' \|\| !searchValue\) return;/);
    assert.match(
      source,
      /e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*setDraftQ\(''\);\s*update\(\{ q: '' \}\);/,
    );
  });

  it('renders a labelled clear button only while the query is non-empty', async () => {
    const source = await readComponent();
    assert.match(source, /\{searchValue \? \(/);
    assert.match(source, /className="sector-search-clear"/);
    assert.match(source, /aria-label="Clear directory search"/);
    assert.match(source, /setDraftQ\(''\);\s*update\(\{ q: '' \}\);\s*searchInputRef\.current\?\.focus\(\);/);
    assert.match(source, /import \{ Search, X \} from '\.\/icons';/);
  });

  it('clear button styles come from shared tokens and grow on coarse pointers', async () => {
    const css = await readApp('globals.css');
    assert.match(css, /\.sector-search-field:has\(\.sector-search-clear\) \.sector-search input \{\s*padding-right: 2rem;\s*\}/);
    assert.match(
      css,
      /\.sector-search-clear \{[\s\S]*?border-radius: var\(--radius-control\);[\s\S]*?color: var\(--muted-foreground\);[\s\S]*?\}/,
    );
    assert.match(
      css,
      /\.sector-search-clear:hover \{\s*background: var\(--muted\);\s*color: var\(--foreground\);\s*\}/,
    );
    assert.match(css, /\.theme-toggle button,\s*\.sector-search-clear \{\s*width: var\(--touch-target\);\s*height: var\(--touch-target\);\s*\}/);
  });
});