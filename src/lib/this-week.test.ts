/* @vitest-environment node */

import { describe, expect, it } from 'vitest';
import type { Development, Policy } from '@/types';
import type { DatedEntry } from '@/lib/legislation/overview';
import {
  buildWeeklyActivityStream,
  collectionAnchor,
  deadlinesDueSoon,
  isUrgentCountdown,
  precisionDateTime,
  selectRecentActivityFallback,
  selectUpcomingPolicyDates,
  selectWeeklyArticles,
  selectWeeklyDevelopments,
  splitUpcomingDeadlines,
  upcomingDateCountdown,
  weekWindowEndingAt,
  type WeeklyArticle,
} from './this-week';

const ANCHOR = '2026-09-20T19:33:45.435Z';

function development(
  overrides: Partial<Development> & { id: string },
): Development {
  return {
    title: overrides.id,
    url: 'https://www.example.gov.au/',
    sourceId: 'test-source',
    sourceName: 'Test source',
    jurisdiction: 'federal',
    detectedAt: ANCHOR,
    relevanceScore: 0.65,
    classification: 'heuristic',
    assessment: {
      method: 'heuristic',
      assessedAt: ANCHOR,
      promptVersion: 'test',
    },
    verification: { status: 'verified', source: { url: 'https://www.example.gov.au/' } },
    status: 'detected',
    ...overrides,
  } as Development;
}

function article(
  overrides: Partial<WeeklyArticle> & { slug: string },
): WeeklyArticle {
  return {
    type: 'instrument_note',
    title: overrides.slug,
    summary: 'Summary text',
    publishedAt: '2026-09-18',
    cites: [],
    ...overrides,
  };
}

function policy(overrides: Partial<Policy> & { id: string }): Policy {
  return {
    title: overrides.id,
    description: '',
    jurisdiction: 'federal',
    type: 'guideline',
    status: 'active',
    effectiveDate: '2026-01-01',
    dates: [],
    agencies: [],
    sourceUrl: 'https://www.example.gov.au/',
    content: '',
    aiSummary: '',
    tags: [],
    createdAt: ANCHOR,
    updatedAt: ANCHOR,
    verification: {
      status: 'verified',
      source: { url: 'https://www.example.gov.au/' },
    },
    ...overrides,
  } as Policy;
}

describe('collectionAnchor', () => {
  it('prefers the last usable run over the last collection attempt', () => {
    expect(
      collectionAnchor({
        lastUsableAt: '2026-09-20T19:33:45.000Z',
        lastCollectedAt: '2026-09-19T00:00:00.000Z',
      }),
    ).toBe('2026-09-20T19:33:45.000Z');
  });

  it('falls back to the last collection attempt when no run is usable', () => {
    expect(
      collectionAnchor({ lastUsableAt: null, lastCollectedAt: '2026-09-19T00:00:00.000Z' }),
    ).toBe('2026-09-19T00:00:00.000Z');
  });

  it('returns null when neither timestamp exists so callers stay render-pure', () => {
    expect(collectionAnchor({ lastUsableAt: null, lastCollectedAt: null })).toBeNull();
  });
});

describe('weekWindowEndingAt', () => {
  it('derives a 7-day window ending at the collection anchor', () => {
    const window = weekWindowEndingAt(ANCHOR);
    expect(window).not.toBeNull();
    expect(window!.end).toBe(new Date(ANCHOR).getTime());
    expect(window!.end - window!.start).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('returns null without an anchor so pages stay render-pure', () => {
    expect(weekWindowEndingAt(null)).toBeNull();
    expect(weekWindowEndingAt('')).toBeNull();
    expect(weekWindowEndingAt('not-a-date')).toBeNull();
  });
});

describe('selectWeeklyDevelopments', () => {
  const window = weekWindowEndingAt(ANCHOR)!;

  it('keeps only verified, non-dismissed detections inside the window', () => {
    const items = [
      development({ id: 'in-window', detectedAt: '2026-09-18T00:00:00.000Z' }),
      development({
        id: 'dismissed-in-window',
        status: 'dismissed',
        detectedAt: '2026-09-17T00:00:00.000Z',
      }),
      development({
        id: 'unverified-in-window',
        verification: {
          status: 'needs_review',
          source: { url: 'https://www.example.gov.au/' },
        },
        detectedAt: '2026-09-16T00:00:00.000Z',
      }),
      development({
        id: 'before-window',
        detectedAt: '2026-09-01T00:00:00.000Z',
      }),
    ];
    const selected = selectWeeklyDevelopments(items, window);
    expect(selected.map((item) => item.id)).toEqual(['in-window']);
  });

  it('ranks direct-document change detections (score 1) above machine-scored items', () => {
    const items = [
      development({
        id: 'machine-strong',
        relevanceScore: 0.65,
        detectedAt: '2026-09-19T00:00:00.000Z',
      }),
      development({
        id: 'direct-change',
        relevanceScore: 1,
        classification: 'ai',
        detectedAt: '2026-09-18T00:00:00.000Z',
      }),
      development({
        id: 'direct-change-newer',
        relevanceScore: 1,
        classification: 'ai',
        detectedAt: '2026-09-19T12:00:00.000Z',
      }),
    ];
    const selected = selectWeeklyDevelopments(items, window);
    expect(selected.map((item) => item.id)).toEqual([
      'direct-change-newer',
      'direct-change',
      'machine-strong',
    ]);
  });

  it('includes developments detected exactly at the window boundary', () => {
    const itemsAtStart = [
      development({ id: 'boundary', detectedAt: new Date(window.start).toISOString() }),
    ];
    expect(selectWeeklyDevelopments(itemsAtStart, window).map((i) => i.id)).toEqual([
      'boundary',
    ]);
  });

  it('includes developments detected exactly at the window end', () => {
    const itemsAtEnd = [development({ id: 'at-end', detectedAt: ANCHOR })];
    expect(selectWeeklyDevelopments(itemsAtEnd, window).map((i) => i.id)).toEqual(['at-end']);
  });

  it('excludes developments with an unparseable detection time', () => {
    const items = [development({ id: 'invalid-time', detectedAt: 'not-a-date' })];
    expect(selectWeeklyDevelopments(items, window)).toEqual([]);
  });

  it('does not mutate the input order', () => {
    const machineStrong = development({ id: 'a', relevanceScore: 0.65 });
    const directChange = development({ id: 'b', relevanceScore: 1 });
    const items = [machineStrong, directChange];
    selectWeeklyDevelopments(items, window);
    expect(items.map((item) => item.id)).toEqual(['a', 'b']);
  });
});

describe('selectWeeklyArticles', () => {
  const window = weekWindowEndingAt(ANCHOR)!;

  it('selects published articles inside the Sydney calendar-day window newest first', () => {
    const items = [
      article({ slug: 'older-before', publishedAt: '2026-09-13' }),
      article({ slug: 'start-day', publishedAt: '2026-09-14' }),
      article({ slug: 'mid-week', publishedAt: '2026-09-18' }),
      article({ slug: 'end-day', publishedAt: '2026-09-21' }),
      article({ slug: 'future', publishedAt: '2026-09-22' }),
    ];
    expect(selectWeeklyArticles(items, window).map((item) => item.slug)).toEqual([
      'end-day',
      'mid-week',
      'start-day',
    ]);
  });

  it('breaks ties on the same publication day alphabetically by slug', () => {
    const items = [
      article({ slug: 'zeta-note', publishedAt: '2026-09-18' }),
      article({ slug: 'alpha-note', publishedAt: '2026-09-18' }),
    ];
    expect(selectWeeklyArticles(items, window).map((item) => item.slug)).toEqual([
      'alpha-note',
      'zeta-note',
    ]);
  });
});

describe('buildWeeklyActivityStream', () => {
  const window = weekWindowEndingAt(ANCHOR)!;

  it('merges articles, verified developments, and legislative stages newest first', () => {
    const stage: DatedEntry = {
      record: policy({ id: 'tracked-bill', type: 'legislation' }) as DatedEntry['record'],
      date: '2026-09-19',
      precision: 'day',
      label: 'Passed the Senate',
      sourceUrl: 'https://www.aph.gov.au/bill',
    };
    const stream = buildWeeklyActivityStream({
      articles: [article({ slug: 'note-1', publishedAt: '2026-09-19' })],
      developments: [
        development({ id: 'dev-1', detectedAt: '2026-09-20T01:00:00.000Z' }),
        development({
          id: 'unconfirmed',
          detectedAt: '2026-09-20T01:00:00.000Z',
          verification: { status: 'needs_review', source: { url: 'https://www.example.gov.au/' } },
        }),
      ],
      stages: [stage],
      window,
    });
    expect(stream.map((item) => item.id)).toEqual([
      'development:dev-1',
      'legislation:tracked-bill:2026-09-19:Passed the Senate',
      'article:note-1',
    ]);
  });

  it('orders same-day items legislation first, then articles, then developments', () => {
    const stage: DatedEntry = {
      record: policy({ id: 'bill' }) as DatedEntry['record'],
      date: '2026-09-19',
      precision: 'day',
      label: 'Introduced',
      sourceUrl: 'https://www.aph.gov.au/bill',
    };
    const stream = buildWeeklyActivityStream({
      articles: [article({ slug: 'note', publishedAt: '2026-09-19' })],
      developments: [development({ id: 'dev', detectedAt: '2026-09-18T20:00:00.000Z' })],
      stages: [stage],
      window,
    });
    expect(stream.map((item) => item.id)).toEqual([
      'legislation:bill:2026-09-19:Introduced',
      'article:note',
      'development:dev',
    ]);
  });

  it('places a detection late in the UTC day on the following Sydney day', () => {
    const stage: DatedEntry = {
      record: policy({ id: 'bill' }) as DatedEntry['record'],
      date: '2026-09-19',
      precision: 'day',
      label: 'Introduced',
      sourceUrl: 'https://www.aph.gov.au/bill',
    };
    const stream = buildWeeklyActivityStream({
      articles: [article({ slug: 'note', publishedAt: '2026-09-20' })],
      developments: [development({ id: 'dev', detectedAt: '2026-09-19T23:00:00.000Z' })],
      stages: [stage],
      window,
    });
    expect(stream.map((item) => item.id)).toEqual([
      'article:note',
      'development:dev',
      'legislation:bill:2026-09-19:Introduced',
    ]);
  });

  it('orders same-day same-kind items by id and ranks higher development scores first', () => {
    const stream = buildWeeklyActivityStream({
      articles: [
        article({ slug: 'zeta', publishedAt: '2026-09-18' }),
        article({ slug: 'alpha', publishedAt: '2026-09-18' }),
      ],
      developments: [
        development({
          id: 'dev-low',
          detectedAt: '2026-09-18T12:00:00.000Z',
          relevanceScore: 0.2,
        }),
        development({
          id: 'dev-high',
          detectedAt: '2026-09-18T12:00:00.000Z',
          relevanceScore: 0.9,
        }),
      ],
      stages: [],
      window,
    });
    expect(stream.map((item) => item.id)).toEqual([
      'article:alpha',
      'article:zeta',
      'development:dev-high',
      'development:dev-low',
    ]);
  });
});

describe('selectRecentActivityFallback', () => {
  const window = weekWindowEndingAt(ANCHOR)!;
  const before = (days: number) => new Date(window.start - days * 86_400_000).toISOString();

  it('returns the newest prior articles and verified developments before the window', () => {
    const result = selectRecentActivityFallback({
      articles: [
        article({ slug: 'prior-note', publishedAt: '2026-09-12' }),
        article({ slug: 'in-window-note', publishedAt: '2026-09-18' }),
      ],
      developments: [
        development({ id: 'old-dev', detectedAt: before(10) }),
        development({ id: 'newer-dev', detectedAt: before(1) }),
        development({ id: 'dismissed', detectedAt: before(1), status: 'dismissed' }),
        development({
          id: 'unverified',
          detectedAt: before(1),
          verification: { status: 'needs_review', source: { url: 'https://www.example.gov.au/' } },
        }),
      ],
      window,
      limit: 3,
    });
    expect(result.map((item) => item.id)).toEqual([
      'development:newer-dev',
      'article:prior-note',
      'development:old-dev',
    ]);
  });

  it('defaults to the five newest prior items', () => {
    const result = selectRecentActivityFallback({
      articles: [
        article({ slug: 'a1', publishedAt: '2026-09-01' }),
        article({ slug: 'a2', publishedAt: '2026-09-02' }),
        article({ slug: 'a3', publishedAt: '2026-09-03' }),
      ],
      developments: [
        development({ id: 'd1', detectedAt: before(20) }),
        development({ id: 'd2', detectedAt: before(19) }),
        development({ id: 'd3', detectedAt: before(18) }),
        development({ id: 'd4', detectedAt: before(17) }),
      ],
      window,
    });
    expect(result.map((item) => item.id)).toEqual([
      'article:a3',
      'article:a2',
      'article:a1',
      'development:d4',
      'development:d3',
    ]);
  });

  it('excludes articles and developments that fall on the window start itself', () => {
    const result = selectRecentActivityFallback({
      articles: [article({ slug: 'start-day', publishedAt: '2026-09-14' })],
      developments: [
        development({ id: 'at-start', detectedAt: new Date(window.start).toISOString() }),
      ],
      window,
    });
    expect(result).toEqual([]);
  });
});

describe('selectUpcomingPolicyDates', () => {
  const upcomingWindow = weekWindowEndingAt(ANCHOR)!;

  it('includes today in Sydney and amended instruments without admitting unverified records', () => {
    const window = weekWindowEndingAt('2026-09-20T23:30:00Z')!;
    const dates: Policy['dates'] = [{ type: 'effective', date: '2026-09-21', precision: 'day' }];
    expect(
      selectUpcomingPolicyDates(
        [
          policy({ id: 'today', dates }),
          policy({ id: 'amended', status: 'amended', dates }),
          policy({
            id: 'unverified',
            dates,
            verification: { status: 'needs_review', source: { url: 'https://example.gov.au' } },
          }),
        ],
        window,
      ).map((i) => i.policyId),
    ).toEqual(['amended', 'today']);
  });

  it("labels a bill's committee report date as such, and other scheduled reviews as reviews", () => {
    const referred = (reportDue: string): Policy['legislative'] => ({
      kind: 'bill',
      ref: { register: 'aph', billId: 'r0000' },
      origin: 'government',
      events: [
        {
          date: '2026-09-01',
          precision: 'day',
          source: { url: 'https://example.gov.au/bill' },
          event: {
            kind: 'referred',
            committee: 'A committee',
            inquiryUrl: 'https://example.gov.au/inquiry',
            reportDue,
          },
        },
      ],
    });
    const dates: Policy['dates'] = [{ type: 'scheduled_review', date: '2026-11-20', precision: 'day' }];
    const items = selectUpcomingPolicyDates(
      [
        policy({ id: 'bill', dates, legislative: referred('2026-11-20') }),
        policy({ id: 'plain', dates }),
      ],
      upcomingWindow,
    );
    expect(items.map((i) => [i.policyId, i.label])).toEqual([
      ['bill', 'Committee report due'],
      ['plain', 'Scheduled review'],
    ]);
  });

  it('retains a current month or year without inventing an exact date', () => {
    const items = [
      policy({ id: 'month', dates: [{ type: 'effective', date: '2026-09-01', precision: 'month' }] }),
      policy({ id: 'year', dates: [{ type: 'effective', date: '2026-01-01', precision: 'year' }] }),
      policy({ id: 'past-month', dates: [{ type: 'effective', date: '2026-08-01', precision: 'month' }] }),
    ];
    expect(selectUpcomingPolicyDates(items, upcomingWindow).map((i) => i.policyId)).toEqual([
      'year',
      'month',
    ]);
  });

  it('rejects impossible calendar dates and deduplicates repeated dates', () => {
    const dates: Policy['dates'] = [
      { type: 'effective', date: '2027-02-30', precision: 'day' },
      { type: 'commenced', date: '2026-11-05', precision: 'day' },
      { type: 'commenced', date: '2026-11-05', precision: 'day' },
    ];
    expect(
      selectUpcomingPolicyDates([policy({ id: 'x', dates })], upcomingWindow).map((i) => i.date),
    ).toEqual(['2026-11-05']);
  });

  it('finds future commencement and consultation dates on proposed/active policies', () => {
    const items = [
      policy({
        id: 'future-commencement',
        status: 'active',
        dates: [
          {
            type: 'effective',
            date: '2026-10-20',
            precision: 'day',
            primary: true,
          },
        ],
      }),
      policy({
        id: 'future-consultation',
        status: 'proposed',
        jurisdiction: 'nsw',
        dates: [
          {
            type: 'consultation_closed',
            date: '2026-12-01',
            precision: 'day',
          },
        ],
      }),
    ];
    const selected = selectUpcomingPolicyDates(items, upcomingWindow);
    expect(selected.map((item) => item.policyId)).toEqual([
      'future-commencement',
      'future-consultation',
    ]);
    expect(selected[0].dateType).toBe('effective');
    expect(selected[0].date).toBe('2026-10-20');
    expect(selected[1].dateType).toBe('consultation_closed');
  });

  it('skips past dates, superseded records and unrelated date types', () => {
    const items = [
      policy({
        id: 'past-date',
        dates: [{ type: 'effective', date: '2026-01-01', precision: 'day' }],
      }),
      policy({
        id: 'superseded',
        status: 'superseded',
        dates: [{ type: 'effective', date: '2026-12-01', precision: 'day' }],
      }),
      policy({
        id: 'published-only',
        dates: [{ type: 'published', date: '2026-12-01', precision: 'day' }],
      }),
    ];
    expect(selectUpcomingPolicyDates(items, upcomingWindow)).toEqual([]);
  });

  it('sorts soonest first and handles month/year precision and Date objects', () => {
    const items = [
      policy({
        id: 'later',
        dates: [{ type: 'effective', date: '2027-01-01', precision: 'month' }],
      }),
      policy({
        id: 'sooner',
        dates: [
          {
            type: 'commenced',
            date: new Date('2026-11-05T00:00:00.000Z'),
            precision: 'day',
          },
        ],
      }),
    ];
    const selected = selectUpcomingPolicyDates(items, upcomingWindow);
    expect(selected.map((item) => item.policyId)).toEqual(['sooner', 'later']);
    expect(selected[0].date).toBe('2026-11-05');
  });

  it('includes compliance and scheduled-review deadlines', () => {
    const items = [
      policy({
        id: 'compliance',
        dates: [{ type: 'compliance_due', date: '2027-07-01', precision: 'month' }],
      }),
      policy({
        id: 'review',
        dates: [{ type: 'scheduled_review', date: '2028-01-01', precision: 'year' }],
      }),
    ];
    expect(
      selectUpcomingPolicyDates(items, upcomingWindow).map((item) => item.dateType),
    ).toEqual(['compliance_due', 'scheduled_review']);
  });
});

describe('splitUpcomingDeadlines', () => {
  const upcomingWindow = weekWindowEndingAt(ANCHOR)!;

  it('keeps future deadlines from public records only, soonest first', () => {
    const items = [
      policy({
        id: 'review-later',
        dates: [{ type: 'scheduled_review', date: '2028-01-01', precision: 'year' }],
      }),
      policy({
        id: 'compliance-sooner',
        dates: [
          { type: 'effective', date: '2026-10-20', precision: 'day', primary: true },
          { type: 'compliance_due', date: '2027-07-01', precision: 'month' },
        ],
      }),
      policy({
        id: 'submissions-soonest',
        status: 'proposed',
        dates: [{ type: 'consultation_closed', date: '2026-11-14', precision: 'day' }],
      }),
      policy({
        id: 'past-deadline',
        dates: [{ type: 'compliance_due', date: '2026-07-01', precision: 'day' }],
      }),
      policy({
        id: 'unverified',
        dates: [{ type: 'compliance_due', date: '2027-01-01', precision: 'day' }],
        verification: { status: 'needs_review', source: { url: 'https://www.example.gov.au/' } },
      }),
      policy({
        id: 'trashed',
        status: 'trashed',
        dates: [{ type: 'compliance_due', date: '2027-01-01', precision: 'day' }],
      }),
      policy({
        id: 'closed-consultation',
        status: 'closed',
        dates: [{ type: 'consultation_closed', date: '2027-01-01', precision: 'day' }],
      }),
    ];
    const { deadlines, other } = splitUpcomingDeadlines(
      selectUpcomingPolicyDates(items, upcomingWindow),
    );
    expect(deadlines.map((item) => `${item.policyId}:${item.dateType}`)).toEqual([
      'submissions-soonest:consultation_closed',
      'compliance-sooner:compliance_due',
      'review-later:scheduled_review',
    ]);
    expect(other.map((item) => `${item.policyId}:${item.dateType}`)).toEqual([
      'compliance-sooner:effective',
    ]);
  });

  it('returns empty lists when nothing is upcoming', () => {
    expect(splitUpcomingDeadlines([])).toEqual({ deadlines: [], other: [] });
  });
});

describe('precisionDateTime', () => {
  it('drops the stored anchor day for month and year precision', () => {
    expect(precisionDateTime('2027-07-01', 'month')).toBe('2027-07');
    expect(precisionDateTime('2028-01-01', 'year')).toBe('2028');
    expect(precisionDateTime('2026-11-14', 'day')).toBe('2026-11-14');
    expect(precisionDateTime(new Date('2026-11-14T00:00:00.000Z'), 'day')).toBe('2026-11-14');
  });
});

describe('upcomingDateCountdown', () => {
  const today = '2026-09-23';

  it('counts whole days for day-precision dates', () => {
    expect(upcomingDateCountdown({ date: '2026-09-23', precision: 'day' }, today)).toBe('today');
    expect(upcomingDateCountdown({ date: '2026-09-24', precision: 'day' }, today)).toBe('tomorrow');
    expect(upcomingDateCountdown({ date: '2026-10-20', precision: 'day' }, today)).toBe('in 27 days');
  });

  it('never invents a day count for month or year precision', () => {
    expect(upcomingDateCountdown({ date: '2026-09-01', precision: 'month' }, today)).toBe('this month');
    expect(upcomingDateCountdown({ date: '2026-12-01', precision: 'month' }, today)).toBeNull();
    expect(upcomingDateCountdown({ date: '2026-01-01', precision: 'year' }, today)).toBe('this year');
    expect(upcomingDateCountdown({ date: '2027-01-01', precision: 'year' }, today)).toBeNull();
  });

  it('marks countdowns within 14 days as urgent', () => {
    expect(isUrgentCountdown('today')).toBe(true);
    expect(isUrgentCountdown('tomorrow')).toBe(true);
    expect(isUrgentCountdown('in 14 days')).toBe(true);
    expect(isUrgentCountdown('in 15 days')).toBe(false);
    expect(isUrgentCountdown('this month')).toBe(false);
    expect(isUrgentCountdown(null)).toBe(false);
  });
});

describe('deadlinesDueSoon', () => {
  const today = '2026-09-23';
  const deadline = (policyId: string, date: string, precision: 'day' | 'month' = 'day') => ({
    policyId,
    policyTitle: policyId,
    jurisdiction: 'federal' as const,
    type: 'guideline' as const,
    status: 'active' as const,
    reviewDue: false,
    sourceUrl: 'https://www.example.gov.au/',
    dateType: 'consultation_closed' as const,
    label: 'Consultation closes',
    date,
    precision,
  });

  it('counts the day-precise deadlines within 14 days and names the soonest', () => {
    const result = deadlinesDueSoon(
      [deadline('later', '2026-10-07'), deadline('sooner', '2026-09-29'), deadline('outside', '2026-10-08')],
      today,
    );
    expect(result?.count).toBe(2);
    expect(result?.first.policyId).toBe('sooner');
  });

  it('is empty when no deadline falls within 14 days', () => {
    expect(deadlinesDueSoon([deadline('outside', '2026-10-08')], today)).toBeNull();
    expect(deadlinesDueSoon([deadline('this-month', '2026-09-01', 'month')], today)).toBeNull();
    expect(deadlinesDueSoon([], today)).toBeNull();
  });
});

describe('selectUpcomingPolicyDates review flag', () => {
  it('flags a date from a record whose review is due', () => {
    const [item] = selectUpcomingPolicyDates(
      [
        policy({
          id: 'stale-record',
          dates: [{ type: 'compliance_due', date: '2027-01-01', precision: 'day' }],
          verification: { status: 'stale', source: { url: 'https://www.example.gov.au/' } },
        }),
      ],
      weekWindowEndingAt(ANCHOR)!,
    );
    expect(item.reviewDue).toBe(true);
  });
});
