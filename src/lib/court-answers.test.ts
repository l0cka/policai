import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  courtAnswerBasisHash,
  resolveCourtAnswers,
  toComparisonRow,
  type CourtAnswersRecord,
} from '@/lib/court-answers';
import { COURT_QUESTION_IDS, readableQuote } from '@/lib/court-questions';
import { getPublicCourtRequirements } from '@/lib/court-requirements';
import { getPolicies } from '@/lib/data-service';

const REVIEWED = {
  status: 'reviewed' as const,
  draftedBy: 'Claude (agent)',
  draftedAt: '2026-12-26',
  reviewedBy: 'Editor',
  reviewedAt: '2026-12-26',
};
const COUNTY = 'vic-county-court-pnccv-1-2026';
const SUPREME = 'nsw-supreme-court-sc-gen-23';
const LOCAL = 'nsw-local-court-practice-note-genai';

/** The published file as it reads once every entry is reviewed. */
async function allAnswers() {
  const records = JSON.parse(readFileSync('data/court-answers.json', 'utf8')) as CourtAnswersRecord[];
  return resolveCourtAnswers(
    records.map((record) => ({ ...record, review: REVIEWED })),
    await getPolicies({ type: 'practice_note' }),
    await getPublicCourtRequirements(),
  );
}

async function fixture() {
  const [policies, requirements] = await Promise.all([
    getPolicies({ type: 'practice_note' }),
    getPublicCourtRequirements(),
  ]);
  const basis = [`${COUNTY}-022`];
  const quote = requirements.find(({ id }) => id === basis[0])!.source.quote;
  const answer = { group: 'asked', answer: 'Be ready', basis, basisHash: courtAnswerBasisHash([quote]) };
  const none = { group: 'none', answer: 'Nothing recorded', basis: [] };
  const record: CourtAnswersRecord = {
    policyId: COUNTY,
    court: 'County Court of Victoria',
    review: REVIEWED,
    answers: { tell: answer, evidence: none, keepOut: none, check: none },
  };
  return { policies, requirements, record };
}

describe('court answers', () => {
  it('shows an answer with the verified wording it rests on', async () => {
    const { policies, requirements, record } = await fixture();
    const [shown] = resolveCourtAnswers([record], policies, requirements);
    expect(shown.answers.tell).toMatchObject({ group: 'asked', answer: 'Be ready' });
    expect(shown.answers.tell.basis[0].source.locator).toBe('section 6 Verification requirement');
    expect(shown.answers.evidence).toMatchObject({ group: 'none', gap: 'none' });
  });

  it('shows nothing for an entry an editor has not reviewed', async () => {
    const { policies, requirements, record } = await fixture();
    const draft = { ...record, review: { status: 'draft' as const, draftedBy: 'Claude (agent)', draftedAt: '2026-12-26' } };
    expect(resolveCourtAnswers([draft], policies, requirements)).toEqual([]);
  });

  it('withholds an answer when its requirement is not public', async () => {
    const { policies, requirements, record } = await fixture();
    const without = requirements.filter(({ id }) => id !== `${COUNTY}-022`);
    const [shown] = resolveCourtAnswers([record], policies, without);
    expect(shown.answers.tell).toEqual({
      group: 'pending',
      answer: 'Awaiting review',
      gap: 'pending',
      basis: [],
    });
  });

  it('withholds an answer when the wording behind it has changed', async () => {
    const { policies, requirements, record } = await fixture();
    const changed = requirements.map((requirement) =>
      requirement.id === `${COUNTY}-022`
        ? { ...requirement, source: { ...requirement.source, quote: 'New wording.' } }
        : requirement,
    );
    const [shown] = resolveCourtAnswers([record], policies, changed);
    expect(shown.answers.tell.gap).toBe('pending');
  });

  it('drops a court whose instrument is no longer active', async () => {
    const { policies, requirements, record } = await fixture();
    const superseded = policies.map((policy) =>
      policy.id === COUNTY ? { ...policy, status: 'superseded' as const } : policy,
    );
    expect(resolveCourtAnswers([record], superseded, requirements)).toEqual([]);
  });

  it('answers for a court that adopts another court’s instrument', async () => {
    const answers = await allAnswers();
    const local = answers.find(({ policyId }) => policyId === LOCAL)!;
    const supreme = answers.find(({ policyId }) => policyId === SUPREME)!;
    expect(local.follows).toMatchObject({ policyId: SUPREME, court: 'Supreme Court of New South Wales' });
    expect(local.follows?.adoption.source.locator).toBe('paragraph 1.2');
    expect(local.answers).toEqual(supreme.answers);
  });

  it('never publishes an answer without wording or a stated gap', async () => {
    const answers = await allAnswers();
    expect(answers.length).toBeGreaterThan(0);
    for (const court of answers) {
      for (const id of COURT_QUESTION_IDS) {
        const { gap, basis } = court.answers[id];
        expect(Boolean(gap), `${court.policyId} ${id}`).toBe(basis.length === 0);
      }
    }
  });

  it('keeps the wording itself out of the comparison rows', async () => {
    const row = toComparisonRow((await allAnswers()).find(({ policyId }) => policyId === COUNTY)!);
    expect(row.answers.tell.basisIds).toContain(`${COUNTY}-022`);
    expect(JSON.stringify(row)).not.toContain('Court users must be prepared');
  });
});

describe('readableQuote', () => {
  it('drops extraction Markdown and keeps every word', () => {
    expect(readableQuote('used: > (a) to summarise; > > (b) their _own_ words, see [AustLII](https://www.austlii.edu.au/) .')).toBe(
      'used: (a) to summarise; (b) their own words, see AustLII .',
    );
    expect(readableQuote('keeps snake_case_name')).toBe('keeps snake_case_name');
  });
});
