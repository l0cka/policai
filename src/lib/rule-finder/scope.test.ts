import { describe, expect, it } from 'vitest';
import { buildPolicy } from '@/test/factories';
import { decodeAnswers, encodeAnswers } from './questions';
import { findRules, parseRuleScopes, reviewedRuleCount, ruleScopeCoverage, type RuleScope } from './scope';

const reviewed = {
  status: 'reviewed',
  draftedBy: 'Claude (agent)',
  draftedAt: '2026-10-23',
  reviewedBy: 'Daniel Alkurdi',
  reviewedAt: '2026-10-23',
} as const;

function rule(policyId: string, overrides: Record<string, unknown> = {}) {
  return {
    policyId,
    kind: 'rule',
    legalForce: 'binding',
    appliesTo: ['commonwealth_entity'],
    scope: { quote: 'This policy applies to all non-corporate Commonwealth entities.', pinpoint: 'para 1', url: 'https://example.gov.au/policy' },
    review: reviewed,
    ...overrides,
  };
}

describe('parseRuleScopes', () => {
  it('reads a rule and a record that sets no obligation', () => {
    const scopes = parseRuleScopes([
      rule('dta-policy'),
      { policyId: 'national-plan', kind: 'not_a_rule', note: 'A strategy; it sets no obligations.', review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '2026-10-23' } },
    ]);
    expect(scopes.map((scope) => scope.kind)).toEqual(['rule', 'not_a_rule']);
  });

  it.each([
    ['an unknown audience', rule('a', { appliesTo: ['everyone_ever'] }), 'unknown audience everyone_ever'],
    ['no audience', rule('a', { appliesTo: [] }), 'appliesTo needs at least one audience'],
    ['an unknown legal force', rule('a', { legalForce: 'sort_of' }), 'unknown legalForce sort_of'],
    ['a quote-less scope', rule('a', { scope: { quote: ' ', pinpoint: 's 6', url: 'https://example.gov.au' } }), "scope needs the instrument's own words"],
    ['a plain-http source', rule('a', { scope: { quote: 'Applies to all.', pinpoint: 's 6', url: 'http://example.gov.au' } }), 'scope.url must be an https URL'],
    ['a reviewed entry with no reviewer', rule('a', { review: { ...reviewed, reviewedBy: '' } }), 'a reviewed scope needs reviewedBy'],
    ['a non-string audience', rule('a', { appliesTo: [42] }), 'unknown audience 42'],
    ['a duplicate audience', rule('a', { appliesTo: ['court_user', 'court_user'] }), 'duplicate audience'],
    ['a malformed draftedAt', rule('a', { review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '23-10-2026' } }), 'review.draftedAt must be YYYY-MM-DD'],
    ['a review approved before it was drafted', rule('a', { review: { ...reviewed, reviewedAt: '2026-10-22' } }), 'reviewedAt is before draftedAt'],
    ['a review that is not an object', rule('a', { review: null }), 'review must be an object'],
    ['a review with no drafter', rule('a', { review: { status: 'draft', draftedBy: '', draftedAt: '2026-10-23' } }), 'review needs draftedBy'],
    ['an unknown review status', rule('a', { review: { status: 'pending', draftedBy: 'Claude (agent)', draftedAt: '2026-10-23' } }), 'review.status must be draft or reviewed'],
  ])('refuses %s', (_name, entry, message) => {
    expect(() => parseRuleScopes([entry])).toThrow(message);
  });

  it('refuses two entries for one record', () => {
    expect(() => parseRuleScopes([rule('a'), rule('a')])).toThrow('ruleScope:a: duplicate policyId');
  });

  it('refuses a non-array root, a non-object entry and an entry with no policyId', () => {
    expect(() => parseRuleScopes({})).toThrow('ruleScope: expected an array');
    expect(() => parseRuleScopes([null])).toThrow('ruleScope[0]: expected an object');
    expect(() => parseRuleScopes([{ kind: 'rule' }])).toThrow('ruleScope[0]: missing policyId');
  });

  it('refuses an unknown kind and a note-less not_a_rule entry', () => {
    expect(() => parseRuleScopes([{ policyId: 'a', kind: 'maybe', review: reviewed }])).toThrow(
      'ruleScope:a: kind must be rule or not_a_rule',
    );
    expect(() =>
      parseRuleScopes([
        { policyId: 'a', kind: 'not_a_rule', note: ' ', review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '2026-10-23' } },
      ]),
    ).toThrow('ruleScope:a: not_a_rule needs a note');
  });
});

describe('ruleScopeCoverage', () => {
  const now = new Date('2026-10-23T02:00:00Z');

  it('refuses an entry for a record the register lacks, and a proposed record called binding', () => {
    const report = ruleScopeCoverage(
      parseRuleScopes([rule('ghost'), rule('bill')]),
      [{ id: 'bill', status: 'proposed' }],
      now,
    );
    expect(report.errors).toEqual([
      'ruleScope:ghost: no register record has this id',
      'ruleScope:bill: the record is proposed, so its legalForce must be proposed',
    ]);
  });

  it('counts records without an entry in one warning', () => {
    const report = ruleScopeCoverage(parseRuleScopes([rule('a')]), [
      { id: 'a', status: 'active' },
      { id: 'b', status: 'active' },
      { id: 'c', status: 'active' },
    ], now);
    expect(report).toEqual({ errors: [], warnings: ['ruleScope: 2 of 3 register records have no scope entry'] });
  });

  it('refuses a review dated after today', () => {
    const report = ruleScopeCoverage(
      parseRuleScopes([rule('a', { review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '2026-10-24' } })]),
      [{ id: 'a', status: 'active' }],
      now,
    );
    expect(report.errors).toEqual(['ruleScope:a: review date is in the future (Australia/Sydney)']);
  });

  it('refuses a reviewed entry approved after today', () => {
    const report = ruleScopeCoverage(
      parseRuleScopes([rule('a', { review: { ...reviewed, reviewedAt: '2026-10-24' } })]),
      [{ id: 'a', status: 'active' }],
      now,
    );
    expect(report.errors).toEqual(['ruleScope:a: review date is in the future (Australia/Sydney)']);
  });

  it('accepts a review dated today', () => {
    const report = ruleScopeCoverage(parseRuleScopes([rule('a')]), [{ id: 'a', status: 'active' }], now);
    expect(report).toEqual({ errors: [], warnings: [] });
  });

  it('reads the future boundary in Australia/Sydney rather than UTC', () => {
    const sydneyNow = new Date('2026-10-22T13:30:00Z');
    const today = ruleScopeCoverage(
      parseRuleScopes([rule('a', { review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '2026-10-23' } })]),
      [{ id: 'a', status: 'active' }],
      sydneyNow,
    );
    expect(today.errors).toEqual([]);
    const tomorrow = ruleScopeCoverage(
      parseRuleScopes([rule('a', { review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '2026-10-24' } })]),
      [{ id: 'a', status: 'active' }],
      sydneyNow,
    );
    expect(tomorrow.errors).toEqual(['ruleScope:a: review date is in the future (Australia/Sydney)']);
  });

  it('reports the future date and the legal-force refusal together', () => {
    const report = ruleScopeCoverage(
      parseRuleScopes([rule('bill', { review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '2026-10-24' } })]),
      [{ id: 'bill', status: 'proposed' }],
      now,
    );
    expect(report.errors).toEqual([
      'ruleScope:bill: review date is in the future (Australia/Sydney)',
      'ruleScope:bill: the record is proposed, so its legalForce must be proposed',
    ]);
  });

  it('holds not_a_rule entries to the date check only', () => {
    const notARule = (draftedAt: string) => ({
      policyId: 'bill',
      kind: 'not_a_rule',
      note: 'A strategy; it sets no obligations.',
      review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt },
    });
    const scoped = ruleScopeCoverage(parseRuleScopes([notARule('2026-10-23')]), [{ id: 'bill', status: 'proposed' }], now);
    expect(scoped).toEqual({ errors: [], warnings: [] });
    const future = ruleScopeCoverage(parseRuleScopes([notARule('2026-10-24')]), [{ id: 'bill', status: 'proposed' }], now);
    expect(future.errors).toEqual(['ruleScope:bill: review date is in the future (Australia/Sydney)']);
  });
});

describe('findRules', () => {
  const policies = [
    buildPolicy({ id: 'dta-policy', title: 'Policy for the Responsible Use of AI in Government' }),
    buildPolicy({ id: 'nsw-court', title: 'SC Gen 23', jurisdiction: 'nsw' }),
    buildPolicy({ id: 'guidance', title: 'Guidance for AI Adoption' }),
    buildPolicy({ id: 'old-standard', title: 'Voluntary AI Safety Standard', status: 'superseded' }),
    buildPolicy({ id: 'draft-only', title: 'Not yet reviewed' }),
  ];
  const scopes = parseRuleScopes([
    rule('dta-policy', { legalForce: 'government_mandatory' }),
    rule('nsw-court', { appliesTo: ['court_user'] }),
    rule('guidance', { legalForce: 'voluntary', appliesTo: ['any_organisation'] }),
    rule('old-standard', { legalForce: 'voluntary', appliesTo: ['any_organisation'] }),
    rule('draft-only', { review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '2026-10-23' } }),
  ]) satisfies RuleScope[];

  const ids = (answers: Parameters<typeof findRules>[2]) =>
    findRules(scopes, policies, answers).map((group) => [group.force, group.rules.map(({ policy }) => policy.id)]);

  it('groups matching reviewed rules by legal force, always including rules for any organisation', () => {
    expect(ids({ audiences: new Set(['commonwealth_entity']), jurisdictions: new Set() })).toEqual([
      ['government_mandatory', ['dta-policy']],
      ['voluntary', ['guidance']],
    ]);
  });

  it('shows a state rule only to readers who work in that state', () => {
    expect(ids({ audiences: new Set(['court_user']), jurisdictions: new Set() })).toEqual([['voluntary', ['guidance']]]);
    expect(ids({ audiences: new Set(['court_user']), jurisdictions: new Set(['nsw']) })).toEqual([
      ['binding', ['nsw-court']],
      ['voluntary', ['guidance']],
    ]);
  });

  it('round-trips answers through the address bar', () => {
    const answers = { audiences: new Set(['court_user', 'commonwealth_entity'] as const), jurisdictions: new Set(['vic', 'nsw'] as const) };
    const decoded = decodeAnswers(`?${encodeAnswers(answers)}`);
    expect(decoded && [...decoded.audiences].sort()).toEqual(['commonwealth_entity', 'court_user']);
    expect(decoded && [...decoded.jurisdictions]).toEqual(['nsw', 'vic']);
    expect(decodeAnswers('?other=1')).toBeNull();
  });

  it('shows amended records and withholds closed, repealed and trashed ones', () => {
    const policies = [
      buildPolicy({ id: 'amended', title: 'Amended Act', status: 'amended' }),
      buildPolicy({ id: 'closed', title: 'Closed Act', status: 'closed' }),
      buildPolicy({ id: 'repealed', title: 'Repealed Act', status: 'repealed' }),
      buildPolicy({ id: 'trashed', title: 'Trashed Act', status: 'trashed' }),
    ];
    const found = findRules(parseRuleScopes([rule('amended'), rule('closed'), rule('repealed'), rule('trashed')]), policies, {
      audiences: new Set(['commonwealth_entity']),
      jurisdictions: new Set(),
    });
    expect(found.flatMap((group) => group.rules.map(({ policy }) => policy.id))).toEqual(['amended']);
  });

  it('orders groups by legal force and rules by title within a group', () => {
    const policies = [
      buildPolicy({ id: 'zeta', title: 'Zeta Act' }),
      buildPolicy({ id: 'alpha', title: 'Alpha Act' }),
      buildPolicy({ id: 'gov', title: 'Government Guidance' }),
    ];
    const found = findRules(
      parseRuleScopes([rule('zeta'), rule('alpha'), rule('gov', { legalForce: 'government_mandatory' })]),
      policies,
      { audiences: new Set(['commonwealth_entity']), jurisdictions: new Set() },
    );
    expect(found.map((group) => group.force)).toEqual(['binding', 'government_mandatory']);
    expect(found[0].rules.map(({ policy }) => policy.id)).toEqual(['alpha', 'zeta']);
  });

  it('matches universal audiences for every reader', () => {
    const found = findRules(parseRuleScopes([rule('everyone', { appliesTo: ['anyone'] })]), [buildPolicy({ id: 'everyone' })], {
      audiences: new Set(),
      jurisdictions: new Set(),
    });
    expect(found[0].rules.map(({ policy }) => policy.id)).toEqual(['everyone']);
  });

  it('never surfaces a not_a_rule entry', () => {
    const found = findRules(
      parseRuleScopes([{ policyId: 'strategy', kind: 'not_a_rule', note: 'A strategy; it sets no obligations.', review: reviewed }]),
      [buildPolicy({ id: 'strategy' })],
      { audiences: new Set(), jurisdictions: new Set() },
    );
    expect(found).toEqual([]);
  });
});

describe('reviewedRuleCount', () => {
  it('counts reviewed rules only', () => {
    const scopes = parseRuleScopes([
      rule('a'),
      rule('b', { review: { status: 'draft', draftedBy: 'Claude (agent)', draftedAt: '2026-10-23' } }),
      { policyId: 'c', kind: 'not_a_rule', note: 'A strategy; it sets no obligations.', review: reviewed },
    ]);
    expect(reviewedRuleCount(scopes)).toBe(1);
    expect(reviewedRuleCount([])).toBe(0);
  });
});
