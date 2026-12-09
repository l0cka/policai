import { describe, expect, it } from 'vitest';
import { parseRegisterState, registerParams, selectRegisterPolicies, suggestFilterRelaxations, topThemes, toRegisterPolicy, updateRegisterState } from './policy-register';
import { buildPolicy } from '@/test/factories';

describe('register state', () => {
  it('round-trips a shareable research view, including literal all search', () => {
    const state = parseRegisterState(new URLSearchParams('q=all&jurisdiction=nsw,federal&type=policy&status=active&sort=title:asc&view=table&page=3'));
    expect(state).toMatchObject({ search: 'all', jurisdictions: ['nsw', 'federal'], types: ['policy'], statuses: ['active'], sortField: 'title', sortDirection: 'asc', viewMode: 'table', page: 3 });
    expect(parseRegisterState(registerParams(state))).toEqual(state);
  });
  it('validates URL fields, deduplicates filters and ignores invalid page numbers', () => {
    const state = parseRegisterState(new URLSearchParams('jurisdiction=nsw,nope,nsw&type=bad&status=trashed&sort=oops:desc&view=oops&page=Infinity'));
    expect(state).toMatchObject({ jurisdictions: ['nsw'], types: [], statuses: [], sortField: 'effectiveDate', sortDirection: 'desc', viewMode: 'list', page: 1 });
    for (const page of ['-1', '0', '1.5', '2x', '999999999999999999']) expect(parseRegisterState(new URLSearchParams({ page })).page).toBe(1);
  });
  it('resets pagination for changed research criteria but preserves it for a view switch', () => {
    const state = parseRegisterState(new URLSearchParams('page=3'));
    expect(updateRegisterState(state, { search: 'assurance' }).page).toBe(1);
    expect(updateRegisterState(state, { jurisdictions: ['nsw'] }).page).toBe(1);
    expect(updateRegisterState(state, { sortDirection: 'asc' }).page).toBe(1);
    expect(updateRegisterState(state, { viewMode: 'table' }).page).toBe(3);
  });
  it('filters and sorts without changing the source array, using visible jurisdiction names', () => {
    const policies = [buildPolicy({ id: 'federal', jurisdiction: 'federal' }), buildPolicy({ id: 'act', jurisdiction: 'act' })];
    const state = parseRegisterState(new URLSearchParams('sort=jurisdiction:asc'));
    expect(selectRegisterPolicies(policies, state).map(p => p.id)).toEqual(['act', 'federal']);
    expect(policies.map(p => p.id)).toEqual(['federal', 'act']);
    expect(selectRegisterPolicies(policies, { ...state, jurisdictions: ['nsw'] })).toEqual([]);
  });
  it('filters legislative records by the stage their events derive, and round-trips it', () => {
    const source = { url: 'https://www.aph.gov.au/bill' };
    const bill = buildPolicy({
      id: 'bill',
      type: 'legislation',
      legislative: {
        kind: 'bill',
        ref: { register: 'aph', billId: 's1471' },
        origin: 'private_member',
        events: [{ date: '2025-11-24', precision: 'day', event: { kind: 'introduced', chamber: 'upper' }, source }],
      },
    });
    const state = parseRegisterState(new URLSearchParams('stage=before_parliament,passed'));
    expect(state.stages).toEqual(['before_parliament']);
    expect(parseRegisterState(registerParams(state))).toEqual(state);
    expect(selectRegisterPolicies([bill, buildPolicy({ id: 'guideline' })], state).map(p => p.id)).toEqual(['bill']);
    expect(selectRegisterPolicies([bill], { ...state, stages: ['in_force'] })).toEqual([]);
  });
});

describe('suggestFilterRelaxations', () => {
  it('ranks single-filter recoveries by the records they bring back', () => {
    const policies = [
      buildPolicy({ id: 'fed', jurisdiction: 'federal', tags: ['assurance'] }),
      buildPolicy({ id: 'nsw', jurisdiction: 'nsw', tags: ['assurance'] }),
      buildPolicy({ id: 'qld', jurisdiction: 'qld', tags: ['risk'] }),
    ];
    const state = parseRegisterState(new URLSearchParams('q=assurance&jurisdiction=qld&type=framework'));
    expect(selectRegisterPolicies(policies, state)).toEqual([]);
    expect(suggestFilterRelaxations(policies, state)).toEqual([
      { dimension: 'jurisdictions', label: 'Remove Queensland', count: 2, patch: { jurisdictions: [] } },
      { dimension: 'search', label: 'Clear search', count: 1, patch: { search: '' } },
    ]);
    const relaxed = updateRegisterState(state, { jurisdictions: [] });
    expect(selectRegisterPolicies(policies, relaxed).map(p => p.id)).toEqual(['nsw', 'fed']);
  });
  it('offers nothing when no single removal recovers a record', () => {
    const policies = [buildPolicy({ id: 'fed', jurisdiction: 'federal', tags: ['assurance'] })];
    const state = parseRegisterState(new URLSearchParams('q=nonexistent&jurisdiction=nsw'));
    expect(suggestFilterRelaxations(policies, state)).toEqual([]);
  });
  it('recovers records when a stage filter is the blocker', () => {
    const source = { url: 'https://www.aph.gov.au/bill' };
    const bill = buildPolicy({
      id: 'bill',
      type: 'legislation',
      legislative: {
        kind: 'bill',
        ref: { register: 'aph', billId: 's1471' },
        origin: 'private_member',
        events: [{ date: '2025-11-24', precision: 'day', event: { kind: 'introduced', chamber: 'upper' }, source }],
      },
    });
    const state = parseRegisterState(new URLSearchParams('stage=in_force'));
    expect(suggestFilterRelaxations([bill, buildPolicy({ id: 'guideline' })], state)).toEqual([
      { dimension: 'stages', label: 'Remove In force', count: 2, patch: { stages: [] } },
    ]);
  });
  it('caps the suggestions at four and keeps the order deterministic', () => {
    const jurisdictions: ('federal' | 'nsw' | 'qld' | 'vic' | 'wa')[] = ['federal', 'nsw', 'qld', 'vic', 'wa'];
    const policies = jurisdictions.map((jurisdiction, index) =>
      buildPolicy({ id: `record-${index}`, jurisdiction, tags: ['assurance'], themes: ['risk-assurance'] }),
    );
    const state = parseRegisterState(new URLSearchParams('q=assurance&jurisdiction=qld&type=framework&status=active&theme=risk-assurance'));
    const relaxations = suggestFilterRelaxations(policies, state);
    expect(relaxations.map(({ dimension, count }) => ({ dimension, count }))).toEqual([
      { dimension: 'jurisdictions', count: 5 },
      { dimension: 'search', count: 1 },
      { dimension: 'themes', count: 1 },
      { dimension: 'types', count: 1 },
    ]);
    expect(suggestFilterRelaxations(policies, state)).toEqual(relaxations);
  });
});

describe('toRegisterPolicy', () => {
  it('sends the register what it shows, not the full text or source evidence', () => {
    const policy = buildPolicy({ content: 'Full text', aiSummary: 'Summary' });
    const register = toRegisterPolicy({
      ...policy,
      dates: [{ type: 'published', date: '2026-10-30', precision: 'day', primary: true, source: policy.verification.source }],
    });
    expect(register).not.toHaveProperty('content');
    expect(register).not.toHaveProperty('aiSummary');
    expect(register.verification).toEqual({ status: policy.verification.status });
    expect(register.dates).toEqual([{ type: 'published', date: '2026-10-30', precision: 'day', primary: true }]);
    expect(register).toMatchObject({ id: policy.id, title: policy.title, description: policy.description, tags: policy.tags });
  });
});

describe('topThemes', () => {
  it('ranks themes by record count, breaks ties by id and keeps the limit', () => {
    const policies = [
      { themes: ['privacy', 'cyber-security'] },
      { themes: ['privacy', 'ai-governance'] },
      { themes: ['privacy', 'ai-governance', 'generative-ai'] },
    ] as Parameters<typeof topThemes>[0];
    expect(topThemes(policies, 2)).toEqual([
      { theme: 'privacy', count: 3 },
      { theme: 'ai-governance', count: 2 },
    ]);
    expect(topThemes(policies, 6).map(({ theme }) => theme)).toEqual([
      'privacy',
      'ai-governance',
      'cyber-security',
      'generative-ai',
    ]);
  });
});
