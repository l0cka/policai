import { buildTrackerRows, computeDashboardMetrics, type TrackerRow } from './analytics';
import type { AuditCatalog } from './catalog';
import { buildDemoAssessmentDetail } from './demo-workspace';
import type { ReadinessStatus } from './workspace';

export type SamplePreviewStatus = Exclude<ReadinessStatus, 'not_applicable_documented'>;

export interface SamplePreviewRow {
  policyId: string;
  title: string;
  jurisdiction: string;
  itemCount: number;
  status: SamplePreviewStatus;
}

export interface SamplePreview {
  instrumentCount: number;
  itemCount: number;
  evidenceRecorded: number;
  gapIdentified: number;
  driftReviewRequired: number;
  notAssessed: number;
  rows: SamplePreviewRow[];
}

const ROW_STATUS_ORDER: readonly SamplePreviewStatus[] = [
  'drift_review_required',
  'gap_identified',
  'evidence_recorded',
  'not_assessed',
];

function instrumentStatus(rows: readonly TrackerRow[]): SamplePreviewStatus {
  const statuses = new Set(rows.map((row) => row.readinessStatus));
  if (statuses.has('drift_review_required')) return 'drift_review_required';
  if (statuses.has('gap_identified')) return 'gap_identified';
  if (statuses.has('not_assessed')) return 'not_assessed';
  return 'evidence_recorded';
}

export function buildSamplePreview(
  catalog: AuditCatalog | null,
  todayDate?: string,
): SamplePreview {
  const detail = buildDemoAssessmentDetail({ catalog, todayDate });
  const trackerRows = buildTrackerRows({
    policies: detail.catalog.policies,
    ruleScopes: detail.catalog.ruleScopes,
    obligations: detail.catalog.obligations,
    responses: detail.responses,
    driftEvents: detail.driftEvents,
    todayDate,
  });
  const metrics = computeDashboardMetrics(trackerRows, {
    policies: detail.catalog.policies,
    driftEvents: detail.driftEvents,
    todayDate,
  });

  const rowsByPolicy = new Map<string, TrackerRow[]>();
  for (const row of trackerRows) {
    const list = rowsByPolicy.get(row.policyId) ?? [];
    list.push(row);
    rowsByPolicy.set(row.policyId, list);
  }

  const instruments = detail.catalog.policies.flatMap((policy) => {
    const rows = rowsByPolicy.get(policy.id);
    if (!rows) return [];
    return [
      {
        policyId: policy.id,
        title: policy.title,
        jurisdiction: policy.jurisdiction.toLowerCase(),
        itemCount: rows.length,
        status: instrumentStatus(rows),
      },
    ];
  });

  const rows = ROW_STATUS_ORDER.flatMap((status) => {
    const match = instruments.find((item) => item.status === status);
    return match ? [match] : [];
  });

  return {
    instrumentCount: metrics.totalPolicies,
    itemCount: metrics.total,
    evidenceRecorded: metrics.evidenceRecorded,
    gapIdentified: metrics.gapIdentified,
    driftReviewRequired: metrics.driftReviewRequired,
    notAssessed: metrics.notAssessed,
    rows,
  };
}
