import { describe, expect, it } from 'vitest';
import type { Host } from '@/lib/pipeline/host';
import { parseBodies } from './bodies';

function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'disr',
    name: 'Department of Industry, Science and Resources',
    jurisdiction: 'federal',
    tier: 'A',
    hosts: ['www.industry.gov.au'],
    scope: { status: 'unassessed' },
    ...overrides,
  };
}

describe('parseBodies', () => {
  it('parses a valid entry into a body', () => {
    expect(parseBodies([entry()])).toEqual([
      {
        id: 'disr',
        name: 'Department of Industry, Science and Resources',
        jurisdiction: 'federal',
        tier: 'A',
        hosts: ['www.industry.gov.au' as Host],
        scope: { status: 'unassessed' },
      },
    ]);
  });

  it('parses an empty array', () => {
    expect(parseBodies([])).toEqual([]);
  });

  it('keeps each scope variant intact', () => {
    const bodies = parseBodies([
      entry({ id: 'one', scope: { status: 'unassessed' } }),
      entry({ id: 'two', scope: { status: 'in_scope', decidedAt: '2026-10-01', decidedBy: 'Daniel' } }),
      entry({
        id: 'three',
        scope: { status: 'out_of_scope', decidedAt: '2026-10-01', decidedBy: 'Daniel', reason: 'no published register' },
      }),
    ]);
    expect(bodies.map((body) => body.scope)).toEqual([
      { status: 'unassessed' },
      { status: 'in_scope', decidedAt: '2026-10-01', decidedBy: 'Daniel' },
      { status: 'out_of_scope', decidedAt: '2026-10-01', decidedBy: 'Daniel', reason: 'no published register' },
    ]);
  });

  it('rejects input that is not an array', () => {
    expect(() => parseBodies({ id: 'disr' })).toThrow('bodies: expected an array');
    expect(() => parseBodies(null)).toThrow('bodies: expected an array');
  });

  it('rejects an entry that is not an object', () => {
    expect(() => parseBodies(['disr'])).toThrow('bodies[0]: expected an object');
    expect(() => parseBodies([null])).toThrow('bodies[0]: expected an object');
  });

  describe('id', () => {
    it.each(['', 'PMc', 'pm_c', '-pmc', 'pmc-', 'pm--c', 'pm c', 'pmc.au'])(
      'rejects the malformed id %j',
      (id) => {
        expect(() => parseBodies([entry({ id })])).toThrow(/invalid id/);
      },
    );

    it('rejects a missing id', () => {
      const { id: _id, ...rest } = entry();
      expect(() => parseBodies([rest])).toThrow(/invalid id/);
    });

    it('accepts hyphenated lower-case ids', () => {
      expect(parseBodies([entry({ id: 'disr-2' })])[0].id).toBe('disr-2');
    });

    it('rejects duplicate ids', () => {
      expect(() => parseBodies([entry(), entry({ name: 'Another name' })])).toThrow('bodies:disr: duplicate id');
    });
  });

  describe('name', () => {
    it.each([
      ['empty', ''],
      ['whitespace only', '   '],
      ['missing', undefined],
    ])('rejects a %s name', (_label, name) => {
      expect(() => parseBodies([entry({ name })])).toThrow(/missing name/);
    });
  });

  describe('jurisdiction', () => {
    it.each(['', 'QLD', 'nz', 'undefined'])(
      'rejects the jurisdiction %j',
      (jurisdiction) => {
        expect(() => parseBodies([entry({ jurisdiction })])).toThrow(/invalid jurisdiction/);
      },
    );

    it('accepts every declared jurisdiction', () => {
      const jurisdictions = ['federal', 'nsw', 'vic', 'qld', 'wa', 'sa', 'tas', 'act', 'nt'];
      const bodies = jurisdictions.map((jurisdiction, index) =>
        entry({ id: `body-${index}`, jurisdiction }),
      );
      expect(parseBodies(bodies).map((body) => body.jurisdiction)).toEqual(jurisdictions);
    });
  });

  describe('tier', () => {
    it.each(['', 'a', 'D', 1, null])('rejects the tier %j', (tier) => {
      expect(() => parseBodies([entry({ tier })])).toThrow(/invalid tier/);
    });

    it('accepts A, B and C', () => {
      const bodies = parseBodies([
        entry({ id: 'a-body', tier: 'A' }),
        entry({ id: 'b-body', tier: 'B' }),
        entry({ id: 'c-body', tier: 'C' }),
      ]);
      expect(bodies.map((body) => body.tier)).toEqual(['A', 'B', 'C']);
    });
  });

  describe('hosts', () => {
    it.each([
      ['empty', []],
      ['missing hosts', undefined],
      ['not an array', 'www.industry.gov.au'],
      ['a non-string entry', ['www.industry.gov.au', 42]],
    ])('rejects %s hosts', (_label, hosts) => {
      expect(() => parseBodies([entry({ hosts })])).toThrow(/lower-case host names/);
    });

    it.each([
      'localhost',
      'www.industry.gov.au.',
      '-www.industry.gov.au',
      'www-.industry.gov.au',
      'www..industry.gov.au',
      'WWW.INDUSTRY.GOV.AU',
      'www.industry.gov au',
    ])('rejects the host name %j', (host) => {
      expect(() => parseBodies([entry({ hosts: [host] })])).toThrow(/lower-case host names/);
    });

    it('accepts multi-label lower-case host names', () => {
      const hosts = ['www.pmc.gov.au', 'consult.industry.gov.au', 'ai.gov.au', 'minister2.example.gov.au'];
      expect(parseBodies([entry({ hosts })])[0].hosts).toEqual(hosts);
    });
  });

  describe('scope', () => {
    it.each([
      ['missing', undefined],
      ['a string', 'unassessed'],
      ['an array', []],
    ])('rejects %s scope', (_label, scope) => {
      expect(() => parseBodies([entry({ scope })])).toThrow(/scope must be an object/);
    });

    it('rejects an unknown scope status', () => {
      expect(() => parseBodies([entry({ scope: { status: 'pending' } })])).toThrow(/invalid scope status/);
    });

    it.each([
      '2026-02-30',
      '2026-13-01',
      '2026-3-4',
      '01-10-2026',
      'not a date',
    ])('rejects decidedAt %j', (decidedAt) => {
      expect(() =>
        parseBodies([entry({ scope: { status: 'in_scope', decidedAt, decidedBy: 'Daniel' } })]),
      ).toThrow(/decidedAt must be YYYY-MM-DD/);
    });

    it('accepts a leap day', () => {
      const [body] = parseBodies([
        entry({ scope: { status: 'in_scope', decidedAt: '2024-02-29', decidedBy: 'Daniel' } }),
      ]);
      expect(body.scope).toEqual({ status: 'in_scope', decidedAt: '2024-02-29', decidedBy: 'Daniel' });
    });

    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['whitespace only', '   '],
    ])('rejects %s decidedBy', (_label, decidedBy) => {
      expect(() =>
        parseBodies([entry({ scope: { status: 'in_scope', decidedAt: '2026-10-01', decidedBy } })]),
      ).toThrow(/needs decidedBy/);
    });

    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['whitespace only', '   '],
    ])('requires a %s reason on out_of_scope', (_label, reason) => {
      expect(() =>
        parseBodies([
          entry({ scope: { status: 'out_of_scope', decidedAt: '2026-10-01', decidedBy: 'Daniel', reason } }),
        ]),
      ).toThrow(/needs a reason/);
    });

    it('does not require decidedAt or decidedBy on unassessed scope', () => {
      expect(parseBodies([entry({ scope: { status: 'unassessed', extra: 'ignored' } })])[0].scope).toEqual({
        status: 'unassessed',
      });
    });
  });
});