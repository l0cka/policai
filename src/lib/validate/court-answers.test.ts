import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CourtAnswersRecord } from '@/lib/court-answers';
import { validateCourtAnswers } from '@/lib/validate/court-answers';
import type { CourtRequirement, Policy } from '@/types';

const read = <T,>(file: string) => JSON.parse(readFileSync(`data/${file}.json`, 'utf8')) as T;
const answers = read<CourtAnswersRecord[]>('court-answers');
const requirements = read<CourtRequirement[]>('court-requirements');
const policies = read<Policy[]>('policies');

function edited(change: (records: CourtAnswersRecord[]) => void) {
  const records = structuredClone(answers);
  change(records);
  return validateCourtAnswers(records, requirements, policies);
}

describe('validateCourtAnswers', () => {
  it('accepts the published file', () => {
    expect(validateCourtAnswers(answers, requirements, policies).errors).toEqual([]);
  });

  it('warns, without failing, when the wording behind an answer has changed', () => {
    const report = edited((records) => {
      records[0].answers!.tell.basisHash = '0'.repeat(16);
    });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]).toContain('withholds it');
  });

  it('rejects an answer resting on another court’s requirement', () => {
    const report = edited((records) => {
      records[0].answers!.tell.basis = records[1].answers!.tell.basis;
    });
    expect(report.errors.join()).toContain(`basis must come from ${answers[0].policyId}`);
  });

  it('rejects an unknown group, a missing question and an unknown requirement', () => {
    const report = edited((records) => {
      records[0].answers!.tell.group = 'pending';
      Reflect.deleteProperty(records[0].answers!, 'check');
      records[1].answers!.tell.basis = ['missing'];
    });
    expect(report.errors.join()).toContain('unknown group pending');
    expect(report.errors.join()).toContain('missing answer for check');
    expect(report.errors.join()).toContain('unknown requirement');
  });

  it('requires a reviewer on a reviewed entry', () => {
    const report = edited((records) => {
      Object.assign(records[0].review, { status: 'reviewed', reviewedBy: '' });
    });
    expect(report.errors.join()).toContain('needs reviewedBy');
  });

  it('rejects following an instrument that has no answers of its own', () => {
    const report = edited((records) => {
      records.find((record) => record.follows)!.follows!.policyId = 'qld-courts-genai-guidelines-non-lawyers';
    });
    expect(report.errors.join()).toContain('follows must name an instrument with its own answers');
  });
});
