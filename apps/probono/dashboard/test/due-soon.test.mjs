import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dueSoon } from '../lib/due-soon.ts';

const today = '2026-12-04';
const card = (date, title, precision = 'day') => ({
  key: `${date}-${title}`,
  itemId: 1,
  title,
  url: 'https://example.org',
  date,
  label: 'Submissions close',
  kind: 'action',
  precision,
  alsoReportedBy: [],
  secondary: [],
  checkedOn: null,
});

describe('phone deadline strip', () => {
  it('is absent when no deadline falls within 14 days', () => {
    assert.equal(dueSoon([], today), null);
    assert.equal(dueSoon([card('2026-12-19', 'Fifteen days out'), card('2027-01-10', 'Next year')], today), null);
  });

  it('counts day 0 and day 14 and leaves out day 15', () => {
    const due = dueSoon([card('2026-12-19', 'Day 15'), card('2026-12-18', 'Day 14'), card('2026-12-04', 'Today')], today);
    assert.equal(due?.count, 2);
    assert.equal(due?.first.title, 'Today');
    assert.equal(due?.days, 0);
  });

  it('names the soonest deadline whatever the input order', () => {
    const due = dueSoon([card('2026-12-14', 'Ten days'), card('2026-12-10', 'Six days'), card('2026-12-30', 'Later')], today);
    assert.deepEqual([due?.count, due?.first.title, due?.days], [2, 'Six days', 6]);
  });

  it('ignores past dates and dates without a known day', () => {
    assert.equal(dueSoon([card('2026-12-03', 'Yesterday'), card('2026-12-01', 'This month', 'month')], today), null);
  });
});
