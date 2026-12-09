import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs
  .readFileSync(path.resolve(__dirname, 'globals.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const REDUCED_MOTION_QUERY = '@media (prefers-reduced-motion: reduce)';

function matchBlock(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error('unbalanced braces in globals.css');
}

function collectRules(source: string, into: { selector: string; body: string }[] = []) {
  let cursor = 0;
  while (cursor < source.length) {
    const open = source.indexOf('{', cursor);
    if (open === -1) break;
    const selector = source.slice(cursor, open).trim();
    const close = matchBlock(source, open);
    const body = source.slice(open + 1, close);
    if (selector.startsWith('@')) {
      if (!selector.startsWith('@keyframes') && body.includes('{')) {
        collectRules(body, into);
      }
    } else {
      into.push({ selector, body });
    }
    cursor = close + 1;
  }
  return into;
}

function splitSelectors(selector: string): string[] {
  return selector.split(',').map((part) => part.trim());
}

const reducedStart = css.indexOf(REDUCED_MOTION_QUERY);
expect(reducedStart).toBeGreaterThanOrEqual(0);
const reducedOpen = css.indexOf('{', reducedStart);
const reducedClose = matchBlock(css, reducedOpen);

const guarded = collectRules(css.slice(reducedOpen + 1, reducedClose)).flatMap((rule) =>
  splitSelectors(rule.selector),
);

const outside = css.slice(0, reducedStart) + css.slice(reducedClose + 1);
const animated = collectRules(outside)
  .filter((rule) => /animation\s*:/.test(rule.body))
  .flatMap((rule) => splitSelectors(rule.selector));

describe('globals.css motion', () => {
  it('declares animations to guard', () => {
    expect(animated).toEqual(
      expect.arrayContaining(['.clause-arrival-flash', '.pulse-live::after', '.dropdown-in']),
    );
  });

  it('disables every animation under prefers-reduced-motion', () => {
    for (const selector of animated) {
      expect(guarded).toContain(selector);
    }
  });
});