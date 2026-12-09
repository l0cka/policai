import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ORGANISATIONS, isClearinghouse } from '../lib/sector-data.ts';
import { isRegisterCrosslinkQuery } from '../lib/radar-state.ts';

const read = (rel) => readFile(new URL(`../${rel}`, import.meta.url), 'utf8');

describe('P0 fixes and UX cross-integration', () => {
  it('defaults /sector explorer to all providers, funding relationship and surfaces clearinghouses', async () => {
    const explorer = await read('app/sector-explorer.tsx');
    assert.match(explorer, /useState<CategoryKey \| null>\(null\)/);
    assert.match(explorer, /useState<RelationshipType>\('funding'\)/);
    assert.match(explorer, /Pro bono clearinghouses/);
    assert.match(explorer, /Aboriginal and Torres Strait Islander Legal Services/);
    assert.match(explorer, /Family Violence Prevention and Legal Services/);
    assert.match(explorer, /National Access to Justice Partnership/);

    const hubs = ORGANISATIONS.filter((org) => isClearinghouse(org)).map((org) => org.name);
    assert.ok(hubs.includes('Justice Connect'));
    assert.ok(hubs.includes('Australian Pro Bono Centre'));
    assert.ok(hubs.includes('Law Access (Western Australia)'));
    assert.ok(hubs.includes('LawRight'));
    assert.ok(hubs.includes('JusticeNet SA'));
  });

  it('updates GitHub URL to l0cka/policai and links Atom feed in layout', async () => {
    const layout = await read('app/layout.tsx');
    assert.match(layout, /https:\/\/github\.com\/l0cka\/policai/);
    assert.doesNotMatch(layout, /probono-radar/);
    assert.match(layout, /href="\/feed\.xml"/);
  });

  it('removes discarded latestItems query and 2000-row networkSignals scan', async () => {
    const radar = await read('lib/radar-data.ts');
    assert.doesNotMatch(radar, /latestItems/);
    assert.doesNotMatch(radar, /LIMIT 2000/);
    assert.match(radar, /cache\(/);
  });

  it('simplifies feed filters, adds page intro and contextual policai.org cross-links', async () => {
    const page = await read('app/page.tsx');
    assert.match(page, /className="page-intro"/);
    assert.match(page, /https:\/\/policai\.org\/courts/);
    assert.match(page, /https:\/\/policai\.org\/guides\/privacy-adm-app-1-7/);
    assert.doesNotMatch(page, /audit\.policai\.org\/pack/);

    const controls = await read('app/radar-controls.tsx');
    assert.doesNotMatch(controls, /Screened out/);
    assert.match(controls, /https:\/\/policai\.org\/search\?q=/);

    const health = await read('app/health/page.tsx');
    assert.match(health, /\/\?filtered=1#radar-feed/);

    const directory = await read('app/sector-directory.tsx');
    assert.match(directory, /\/\?q=\$\{encodeURIComponent\(o\.name\)\}#radar-feed/);
    assert.match(directory, /https:\/\/policai\.org\/courts/);
  });

  it('puts approaching deadlines above opportunities on /this-week with unified cards and Policai bar', async () => {
    const week = await read('app/this-week/page.tsx');
    const deadlinesIdx = week.indexOf('id="week-deadlines"');
    const oppsIdx = week.indexOf('id="week-opportunities"');
    assert.ok(deadlinesIdx > -1 && oppsIdx > -1 && deadlinesIdx < oppsIdx);
    assert.match(week, /<DeadlineList rows=\{deadlines\} showCountdown today=\{today\} \/>/);
    assert.match(week, /Also this week on Policai/);
    assert.match(week, /https:\/\/policai\.org\/this-week/);
  });

  it('matches AI, ADM and court queries for Policai Register cross-link', () => {
    assert.equal(isRegisterCrosslinkQuery('generative AI court rules'), true);
    assert.equal(isRegisterCrosslinkQuery('automated decision making privacy'), true);
    assert.equal(isRegisterCrosslinkQuery('Supreme Court practice note'), true);
    assert.equal(isRegisterCrosslinkQuery('tenancy funding round'), false);
    assert.equal(isRegisterCrosslinkQuery(undefined), false);
  });
});
