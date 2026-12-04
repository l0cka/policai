import { describe, expect, it } from 'vitest';
import { summaryRepeatsDescription } from './policy-summary';

describe('summaryRepeatsDescription', () => {
  it('reports an exact repeat', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary: 'The Act regulates high-impact AI systems.',
        description: 'The Act regulates high-impact AI systems.',
      }),
    ).toBe(true);
  });

  it('ignores case differences', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary: 'The ACT REGULATES high-impact AI systems.',
        description: 'the act regulates HIGH-IMPACT ai systems.',
      }),
    ).toBe(true);
  });

  it('collapses internal whitespace runs before comparing', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary: 'The  Act\nregulates\t high-impact AI systems.',
        description: 'The Act regulates high-impact AI systems.',
      }),
    ).toBe(true);
  });

  it('ignores surrounding whitespace', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary: '  The Act regulates high-impact AI systems.  ',
        description: '\nThe Act regulates high-impact AI systems.\n',
      }),
    ).toBe(true);
  });

  it('treats a non-breaking space as whitespace', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary: 'The Act regulates high-impact AI systems.',
        description: 'The Act regulates high-impact AI systems.',
      }),
    ).toBe(true);
  });

  it('reports distinct content as not a repeat', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary:
          'The Act establishes a mandatory incident register for high-impact AI.',
        description: 'The Act regulates high-impact AI systems.',
      }),
    ).toBe(false);
  });

  it('reports a summary that only extends the description as not a repeat', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary:
          'The Act regulates high-impact AI systems. In plain terms, it also creates an incident register.',
        description: 'The Act regulates high-impact AI systems.',
      }),
    ).toBe(false);
  });

  it('never reports an empty summary as a repeat', () => {
    expect(summaryRepeatsDescription({ aiSummary: '', description: '' })).toBe(
      false,
    );
    expect(
      summaryRepeatsDescription({
        aiSummary: '',
        description: 'Some description.',
      }),
    ).toBe(false);
  });

  it('never reports a whitespace-only summary as a repeat', () => {
    expect(
      summaryRepeatsDescription({ aiSummary: '   \n\t ', description: '   \n\t ' }),
    ).toBe(false);
    expect(
      summaryRepeatsDescription({
        aiSummary: '   \n\t ',
        description: 'Some description.',
      }),
    ).toBe(false);
  });

  it('never reports a repeat when the description is empty or blank', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary: 'Some description.',
        description: '',
      }),
    ).toBe(false);
    expect(
      summaryRepeatsDescription({
        aiSummary: 'Some description.',
        description: '   ',
      }),
    ).toBe(false);
  });

  it('treats a non-string summary as empty rather than throwing', () => {
    expect(
      summaryRepeatsDescription({
        aiSummary: undefined as unknown as string,
        description: 'Some description.',
      }),
    ).toBe(false);
  });
});