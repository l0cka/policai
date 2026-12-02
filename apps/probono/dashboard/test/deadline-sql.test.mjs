import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTION_LABEL_SQL, CLOSE_VERB_SQL, NON_DEADLINE_SQL } from '../lib/deadline-data.ts';
import { effectiveKind, looksLikeNonDeadline } from '../lib/deadline-model.ts';
import { cleanListingTitle as dashboardCleanListingTitle } from '../lib/display-title.ts';

function toJsRegex(sqlLiteral) {
  return new RegExp(sqlLiteral.slice(1, -1).replaceAll('\\y', '\\b'), 'i');
}

function extractRegexLiteral(source, name) {
  const match = new RegExp(`(?:export\\s+)?const\\s+${name}\\s*=\\s*(\\/.+\\/[a-z]*);`).exec(source);
  assert.ok(match, `expected regex constant ${name}`);
  return match[1];
}

function normalizeSqlRegex(sqlLiteral) {
  const body = sqlLiteral
    .slice(1, -1)
    .replaceAll('\\y', '\\b')
    .replaceAll('[0-9]', '\\d')
    .replaceAll('5 ?pm', '5\\s?pm');
  return `/${body}/i`;
}

const nonDeadlineSqlRe = toJsRegex(NON_DEADLINE_SQL);
const closeVerbSqlRe = toJsRegex(CLOSE_VERB_SQL);
const actionLabelSqlRe = toJsRegex(ACTION_LABEL_SQL);

const NON_DEADLINE_PROBES = [
  'commence', 'commences', 'commenced', 'commencement', 'commencing',
  'takes effect', 'take effect', 'comes into force', 'come into effect',
  'expo', 'election', 'open', 'opens', 'opened', 'opening', 'launch', 'launched',
  'meeting', 'webinar', 'event', 'forum', 'conference', 'symposium', 'summit',
  'information session', 'info session', 'workshop', 'hearing', 'agm', 'general meeting',
];

const CLOSE_VERB_PROBES = [
  'close', 'closes', 'closed', 'closing', 'due', 'deadline',
  'lodge', 'lodges', 'lodged', 'lodging', 'lodgement',
  'apply by 16 October', 'register by Friday', 'until 30 November',
  'no later than Friday', 'before 5pm', 'by 16 October', 'by 5pm',
  'by 5 pm', 'by midnight', 'by cob', 'by close', 'by mon', 'by fri',
];

const NON_CLOSE_VERB_PROBES = [
  'opens on Monday', 'webinar on Tuesday', 'application portal', 'information session',
];

const ACTION_LABEL_PROBES = [
  'Submissions close', 'Closing date', 'Report due', 'Grant deadline',
  'Submit feedback', 'Lodge application', 'Apply for fellowship',
  'Register by Friday', 'Registrations close', 'Nominations open until close',
  'Expression of interest', 'Expressions of interest', 'EOI', 'Tender',
];

const NON_ACTION_LABEL_PROBES = [
  'Report released', 'New funding announced', 'Policy update', 'Register for updates',
];

const LISTING_TITLE_SAMPLES = [
  'High Court refuses special leave',
  'C# for lawyers',
  '  Extra   whitespace   title  ',
  'PRF News\\ \\ \\ \\ August 27, 2026\\ \\ August 27, 2026\\ \\ ##### PRF seeking experienced consultant',
  'Legal development\\ \\ \\ \\ ### A free for all? Consultation opens\\ September 11, 2026\\ Discover more',
  'News\\ 14/09/2026\\ Community legal centres welcome federal funding package\\ Read more',
  '2026-09-14\\ Read more',
  '### Administrative Review Council Inquiry',
  '### \\ Actual headline after empty heading',
];

describe('deadline SQL rules mirror the JS model', () => {
  it('NON_DEADLINE_SQL matches every phrase the JS non-deadline rule matches', () => {
    for (const probe of NON_DEADLINE_PROBES) {
      assert.equal(looksLikeNonDeadline(probe), true, `JS matches ${probe}`);
      assert.ok(nonDeadlineSqlRe.test(probe), `SQL matches ${probe}`);
    }
  });

  it('CLOSE_VERB_SQL matches every close phrase that overrides non-deadline text in JS', () => {
    for (const probe of CLOSE_VERB_PROBES) {
      assert.equal(looksLikeNonDeadline('Applications open', probe), false, `JS overrides on ${probe}`);
      assert.ok(closeVerbSqlRe.test(probe), `SQL matches ${probe}`);
    }
    for (const probe of NON_CLOSE_VERB_PROBES) {
      assert.equal(looksLikeNonDeadline('Applications open', probe), true, `JS keeps non-deadline on ${probe}`);
      assert.equal(closeVerbSqlRe.test(probe), false, `SQL rejects ${probe}`);
    }
  });

  it('ACTION_LABEL_SQL matches the same legacy action labels as effectiveKind', () => {
    for (const probe of ACTION_LABEL_PROBES) {
      assert.equal(effectiveKind({ label: probe }), 'action', `JS classifies ${probe} as action`);
      assert.ok(actionLabelSqlRe.test(probe), `SQL matches ${probe}`);
    }
    for (const probe of NON_ACTION_LABEL_PROBES) {
      assert.equal(effectiveKind({ label: probe }), 'milestone', `JS classifies ${probe} as milestone`);
      assert.equal(actionLabelSqlRe.test(probe), false, `SQL rejects ${probe}`);
    }
  });
});

describe('read-only parity between dashboard and worker copies', () => {
  const dashboardDeadlineSource = readFileSync(new URL('../lib/deadline-model.ts', import.meta.url), 'utf8');
  const workerDeadlineSource = readFileSync(new URL('../../worker/src/lib/deadline-rules.ts', import.meta.url), 'utf8');
  const dashboardTitleSource = readFileSync(new URL('../lib/display-title.ts', import.meta.url), 'utf8');
  const workerTitleUrl = new URL('../../worker/src/lib/listing-title.ts', import.meta.url);
  const workerTitleSource = readFileSync(workerTitleUrl, 'utf8');

  it('keeps deadline regexes identical across dashboard, worker, and SQL', () => {
    for (const name of ['CLOSE_VERB_RE', 'NON_DEADLINE_RE', 'ACTION_LABEL_RE']) {
      assert.equal(
        extractRegexLiteral(workerDeadlineSource, name),
        extractRegexLiteral(dashboardDeadlineSource, name),
        `${name} drifted between dashboard and worker`,
      );
    }
    assert.equal(normalizeSqlRegex(NON_DEADLINE_SQL), extractRegexLiteral(dashboardDeadlineSource, 'NON_DEADLINE_RE'));
    assert.equal(normalizeSqlRegex(CLOSE_VERB_SQL), extractRegexLiteral(dashboardDeadlineSource, 'CLOSE_VERB_RE'));
    assert.equal(normalizeSqlRegex(ACTION_LABEL_SQL), extractRegexLiteral(dashboardDeadlineSource, 'ACTION_LABEL_RE'));
  });

  it('keeps effectiveKind and effectivePrecision literal guards aligned between dashboard and worker', () => {
    const kindGuard = "d.kind === 'action' || d.kind === 'milestone'";
    const precisionGuard = "d.precision === 'day' || d.precision === 'month' || d.precision === 'year'";
    assert.ok(dashboardDeadlineSource.includes(kindGuard));
    assert.ok(workerDeadlineSource.includes(kindGuard));
    assert.ok(dashboardDeadlineSource.includes(precisionGuard));
    assert.ok(workerDeadlineSource.includes(precisionGuard));
  });

  it('keeps cleanListingTitle regexes and behavior aligned between dashboard and worker', async () => {
    for (const name of ['HARD_BREAK_RE', 'HEADING_RE', 'DATE_ONLY_RE', 'TEASER_RE']) {
      assert.equal(
        extractRegexLiteral(workerTitleSource, name),
        extractRegexLiteral(dashboardTitleSource, name),
        `${name} drifted between dashboard and worker`,
      );
    }
    const { cleanListingTitle: workerCleanListingTitle } = await import(workerTitleUrl.href);
    for (const sample of LISTING_TITLE_SAMPLES) {
      assert.equal(
        dashboardCleanListingTitle(sample),
        workerCleanListingTitle(sample),
        `cleanListingTitle diverged for ${JSON.stringify(sample)}`,
      );
    }
  });
});
