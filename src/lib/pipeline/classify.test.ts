/* @vitest-environment node */

import { describe, expect, it } from 'vitest';
import { heuristicClassification } from './classify';

const CANDIDATE = {
  url: 'https://www.example.gov.au/news/ai-assurance-framework',
  title: 'New AI assurance framework for government agencies',
  text: 'The government released a new artificial intelligence assurance framework.',
  dateHint: '2026-06-15',
};

describe('heuristicClassification', () => {
  it('marks keyword-matched candidates as relevant with capped confidence', () => {
    const result = heuristicClassification(CANDIDATE);
    expect(result.classification).toBe('heuristic');
    expect(result.isRelevant).toBe(true);
    expect(result.relevanceScore).toBe(0.65);
    expect(result.assessment).toEqual({
      method: 'heuristic',
      promptVersion: 'keyword-rules-v1',
    });
    expect(result.assessment.model).toBeUndefined();
  });

  it('marks non-matching candidates as irrelevant', () => {
    const result = heuristicClassification({
      url: 'https://www.example.gov.au/news/road-upgrade',
      title: 'Highway upgrade announced',
      text: 'A new highway upgrade for the region.',
    });
    expect(result.isRelevant).toBe(false);
    expect(result.relevanceScore).toBe(0);
  });
});
