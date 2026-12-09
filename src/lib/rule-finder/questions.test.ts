import { describe, expect, it } from 'vitest';
import type { Jurisdiction } from '@/types';
import { AUDIENCES, type Audience, type FinderAnswers, type FinderPolicy, type RuleScope } from './scope';
import { decodeAnswers, encodeAnswers, STATE_JURISDICTIONS, suggestedUseCasesForAudiences, suggestFinderRecoveries } from './questions';

function answers(overrides: Partial<FinderAnswers> = {}): FinderAnswers {
  return { audiences: new Set<Audience>(), jurisdictions: new Set<Jurisdiction>(), ...overrides };
}

describe('encodeAnswers', () => {
  it('sorts audiences and keeps state jurisdictions in a fixed order so shared links are stable', () => {
    const encoded = encodeAnswers(
      answers({
        audiences: new Set<Audience>(['court_user', 'commonwealth_entity', 'education']),
        jurisdictions: new Set<Jurisdiction>(['nt', 'nsw', 'federal']),
      }),
    );
    const params = new URLSearchParams(encoded);
    expect(params.get('who')).toBe('commonwealth_entity,court_user,education');
    expect(params.get('where')).toBe('nsw,nt');
  });

  it('never emits federal in where, because the finder always includes federal rules', () => {
    const encoded = encodeAnswers(answers({ jurisdictions: new Set<Jurisdiction>(['federal']) }));
    expect(new URLSearchParams(encoded).get('where')).toBe('');
  });

  it('trims and truncates the use case to 300 characters', () => {
    const encoded = encodeAnswers(answers({ useCase: `  ${'a'.repeat(350)}  ` }));
    expect(new URLSearchParams(encoded).get('use')).toBe('a'.repeat(300));
  });

  it('omits a whitespace-only use case', () => {
    const encoded = encodeAnswers(answers({ useCase: '   ' }));
    expect(new URLSearchParams(encoded).has('use')).toBe(false);
  });

  it('escapes a use case so it cannot inject parameters', () => {
    const useCase = 'affidavits &who=judicial_officer where=qld #x=y+z%';
    const encoded = encodeAnswers(answers({ audiences: new Set<Audience>(['education']), useCase }));
    const params = new URLSearchParams(encoded);
    expect([...params.keys()]).toEqual(['who', 'where', 'use']);
    expect(params.get('use')).toBe(useCase);
    expect(params.get('who')).toBe('education');
    expect(params.get('where')).toBe('');
  });
});

describe('decodeAnswers', () => {
  it('refuses a search that lacks either list', () => {
    expect(decodeAnswers('')).toBeNull();
    expect(decodeAnswers('?who=education')).toBeNull();
    expect(decodeAnswers('?where=nsw')).toBeNull();
  });

  it('treats present-but-empty lists as empty answers rather than a refusal', () => {
    expect(decodeAnswers('?who=&where=')).toEqual({ audiences: new Set(), jurisdictions: new Set() });
  });

  it('drops federal, unknown jurisdictions and unknown audience tokens', () => {
    const decoded = decodeAnswers('?who=education,everyone_ever,admin,court_user&where=federal,nsw,zzz');
    expect(decoded && [...decoded.audiences].sort()).toEqual(['court_user', 'education']);
    expect(decoded && [...decoded.jurisdictions]).toEqual(['nsw']);
  });

  it('trims list items, drops empty segments and deduplicates', () => {
    const decoded = decodeAnswers('?who=education,%20education%20,,&where=%20nsw%20,nsw');
    expect(decoded && [...decoded.audiences]).toEqual(['education']);
    expect(decoded && [...decoded.jurisdictions]).toEqual(['nsw']);
  });

  it('keeps a hostile use case as literal text without overriding who or where', () => {
    const decoded = decodeAnswers('?who=education&where=nsw&use=notes%20%26who%3Djudicial_officer');
    expect(decoded?.useCase).toBe('notes &who=judicial_officer');
    expect(decoded && [...decoded.audiences]).toEqual(['education']);
    expect(decoded && [...decoded.jurisdictions]).toEqual(['nsw']);
  });

  it('truncates a long use case and omits a whitespace-only one', () => {
    const long = decodeAnswers(`?who=&where=&use=${'b'.repeat(400)}`);
    expect(long?.useCase).toBe('b'.repeat(300));
    const blank = decodeAnswers('?who=&where=&use=%20%20');
    expect(blank).not.toHaveProperty('useCase');
  });

  it('round-trips answers including the use case', () => {
    const useCase = 'drafting affidavits with ChatGPT & reviewing with an LLM';
    const original = answers({
      audiences: new Set<Audience>(['court_user', 'education']),
      jurisdictions: new Set<Jurisdiction>(['vic', 'nsw']),
      useCase,
    });
    expect(decodeAnswers(`?${encodeAnswers(original)}`)).toEqual({
      audiences: new Set<Audience>(['court_user', 'education']),
      jurisdictions: new Set<Jurisdiction>(['nsw', 'vic']),
      useCase,
    });
  });
});

describe('suggestedUseCasesForAudiences', () => {
  it('leads with audience suggestions and fills the rest with defaults, without duplicates', () => {
    const suggestions = suggestedUseCasesForAudiences(new Set<Audience>(['court_user']), 4);
    expect(suggestions).toHaveLength(4);
    expect(suggestions[0]).toBe('generative AI in affidavits and witness statements');
    expect(suggestions).toContain('human oversight and accountability for AI systems');
    expect(new Set(suggestions).size).toBe(4);
  });

  it('falls back to defaults for audiences with no suggestions of their own', () => {
    expect(suggestedUseCasesForAudiences(new Set<Audience>(['anyone']))).toEqual([
      'human oversight and accountability for AI systems',
      'transparency and disclosure to affected people',
      'automated decision-making privacy obligations',
      'testing, evaluation and cyber security safeguards',
    ]);
  });

  it('honours a smaller limit and stays duplicate-free across audiences', () => {
    const suggestions = suggestedUseCasesForAudiences(new Set<Audience>(['court_user', 'judicial_officer']), 3);
    expect(suggestions).toHaveLength(3);
    expect(new Set(suggestions).size).toBe(3);
  });
});

function reviewedScope(policyId: string, appliesTo: Audience[]): RuleScope {
  return {
    policyId,
    kind: 'rule',
    legalForce: 'binding',
    appliesTo,
    scope: { quote: 'quote', pinpoint: 'pin', url: 'https://example.gov.au/doc' },
    review: { status: 'reviewed', draftedBy: 'draft', draftedAt: '2026-01-01', reviewedBy: 'review', reviewedAt: '2026-01-01' },
  };
}

function registerRow(id: string, jurisdiction: Jurisdiction, status: 'active' | 'superseded' = 'active'): FinderPolicy {
  return { id, title: id, jurisdiction, status };
}

describe('suggestFinderRecoveries', () => {
  it('suggests only the state broadening when that alone recovers a rule', () => {
    const recoveries = suggestFinderRecoveries(
      [reviewedScope('sc-nsw', ['court_user'])],
      [registerRow('sc-nsw', 'nsw')],
      answers({ audiences: new Set<Audience>(['court_user']) }),
    );
    expect(recoveries.map(({ id, recovered }) => ({ id, recovered }))).toEqual([{ id: 'all_states', recovered: 1 }]);
    expect(recoveries[0].label).toBe('Include every state and territory');
  });

  it('adds the combined chip only when it beats every single-axis broadening', () => {
    const recoveries = suggestFinderRecoveries(
      [reviewedScope('fed-edu', ['education']), reviewedScope('sc-nsw', ['court_user'])],
      [registerRow('fed-edu', 'federal'), registerRow('sc-nsw', 'nsw')],
      answers(),
    );
    expect(recoveries.map(({ id, recovered }) => ({ id, recovered }))).toEqual([
      { id: 'both', recovered: 2 },
      { id: 'all_audiences', recovered: 1 },
    ]);
    expect(recoveries[0].label).toBe('Broaden both your answers');
  });

  it('returns nothing when the answers are already maximally broad', () => {
    const recoveries = suggestFinderRecoveries(
      [reviewedScope('sc-nsw', ['court_user'])],
      [registerRow('sc-nsw', 'nsw')],
      answers({
        audiences: new Set<Audience>(AUDIENCES.map(({ key }) => key)),
        jurisdictions: new Set<Jurisdiction>(STATE_JURISDICTIONS),
      }),
    );
    expect(recoveries).toEqual([]);
  });

  it('returns nothing when no broadening can recover a rule', () => {
    const recoveries = suggestFinderRecoveries(
      [reviewedScope('gone', ['court_user'])],
      [registerRow('gone', 'nsw', 'superseded')],
      answers(),
    );
    expect(recoveries).toEqual([]);
  });
});