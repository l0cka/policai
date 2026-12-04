import { describe, expect, it } from 'vitest';
import { buildDemoAssessmentDetail } from './demo-workspace';
import { buildSamplePreview } from './sample-preview';

describe('sample workspace preview', () => {
  const todayDate = '2026-12-04';
  const preview = buildSamplePreview(null, todayDate);
  const detail = buildDemoAssessmentDetail({ catalog: null, todayDate });

  it('reports the same counts the sample workspace shows', () => {
    expect(preview.instrumentCount).toBe(detail.catalog.policies.length);
    expect(preview.itemCount).toBe(detail.assessment.counts.total);
    expect(preview.evidenceRecorded).toBe(detail.assessment.counts.evidenceRecorded);
    expect(preview.gapIdentified).toBe(detail.assessment.counts.gapIdentified);
    expect(preview.driftReviewRequired).toBe(detail.assessment.counts.driftReviewRequired);
    expect(preview.notAssessed).toBe(detail.assessment.counts.notAssessed);
  });

  it('shows one sample instrument for each status, worst first', () => {
    expect(preview.rows.map((row) => row.status)).toEqual([
      'drift_review_required',
      'gap_identified',
      'evidence_recorded',
      'not_assessed',
    ]);
    const titles = new Set(detail.catalog.policies.map((policy) => policy.title));
    for (const row of preview.rows) {
      expect(titles.has(row.title)).toBe(true);
      expect(row.itemCount).toBe(
        detail.responses.filter((response) => response.policyId === row.policyId).length,
      );
    }
  });
});
