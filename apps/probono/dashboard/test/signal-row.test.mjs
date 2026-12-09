import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SignalRow } from '../app/signal-row.tsx';

const item = {
  id: 7,
  title: 'Legal assistance funding round',
  url: 'https://example.org/round',
  blurb: 'A funding round for community legal centres.',
  excerpt: null,
  stream: 'funding',
  opportunity_reason: 'Applications invited from community legal centres',
  published_at: '2026-12-01T02:00:00Z',
  created_at: '2026-12-01T02:00:00Z',
  source_name: 'Fixture source',
};

const render = (props) => renderToStaticMarkup(createElement(SignalRow, { item, ...props }));
const text = (html, cls) => html.match(new RegExp(`class="${cls}"[^>]*>([^<]*)<`))?.[1];

describe('signal row', () => {
  it('renders title, summary, stream, source and date as separate cells', () => {
    const html = render({});
    const order = ['item-dot', 'item-head', 'item-source', 'item-summary', 'item-stream', 'item-date'].map((cls) => html.indexOf(`class="${cls}"`));
    assert.ok(order.every((at, n) => at > -1 && (n === 0 || at > order[n - 1])), html);
    assert.equal(text(html, 'item-summary'), item.blurb);
    assert.equal(text(html, 'item-stream'), 'Funding');
    assert.equal(text(html, 'item-source'), 'Fixture source');
    assert.equal(text(html, 'item-date'), '1 Dec 2026');
  });

  it('labels an open opportunity only where it is the exception', () => {
    assert.doesNotMatch(render({}), /item-label/);
    const mixed = render({ opportunity: true });
    assert.equal(text(mixed, 'item-label'), 'Opportunity');
    assert.equal(text(mixed, 'item-summary'), item.opportunity_reason);
    const allOpportunities = render({ opportunity: true, markOpportunity: false });
    assert.doesNotMatch(allOpportunities, /item-label/);
    assert.equal(text(allOpportunities, 'item-summary'), item.opportunity_reason);
  });

  it('names an unknown stream as text', () => {
    assert.equal(text(render({ item: { ...item, stream: 'other' } }), 'item-stream'), 'Unclassified');
  });

  it('renders an extracted closing-date badge and countdown when present', () => {
    const html = render({
      item: { ...item, closing_date: '2026-12-08' },
      today: '2026-12-04',
    });
    assert.match(html, /class="item-closing due-soon">Closes 8 Dec · in 4 days<\/span>/);
    const pastHtml = render({
      item: { ...item, closing_date: '2026-12-01' },
      today: '2026-12-04',
    });
    assert.doesNotMatch(pastHtml, /item-closing/);
  });

  it('pages that list only opportunities pass markOpportunity={false}', async () => {
    const feed = await readFile(new URL('../app/page.tsx', import.meta.url), 'utf8');
    assert.match(feed, /<SignalRow[^>]*opportunity=\{row\.opportunity_open\}[^>]*markOpportunity=\{!opp\}/);
    const week = await readFile(new URL('../app/this-week/page.tsx', import.meta.url), 'utf8');
    assert.match(week, /closingSoon\.map\(\(item\) => <SignalRow[^>]*opportunity markOpportunity=\{false\}/);
    assert.match(week, /ongoing\.map\(\(item\) => <SignalRow[^>]*opportunity markOpportunity=\{false\}/);
  });

  it('lays out one line in the mock-up column order when the list is wide, two lines otherwise', async () => {
    const css = await readFile(new URL('../app/globals.css', import.meta.url), 'utf8');
    assert.match(css, /\.rows \{\s*container-type: inline-size;/);
    assert.match(css, /grid-template-areas:\s*'dot head date'\s*'dot sub stream';/);
    assert.match(css, /@container \(min-width: 52rem\) \{\s*\.item \{[^}]*grid-template-areas: 'dot head summary stream source date';/);
  });
});
