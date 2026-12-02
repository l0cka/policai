import { describe, expect, it } from 'vitest';
import { buildTrackerRows, computeDashboardMetrics } from './analytics';
import {
  buildDemoAssessmentDetail,
  DEMO_ASSESSMENT_TITLE,
  DEMO_FALLBACK_CATALOG,
  DEMO_ORG_NAME,
  loadDemoAssessmentDetail,
} from './demo-workspace';
import { buildAuditPackDocument, renderAuditPackHtml } from './export-pack';
import { JURISDICTIONS } from './taxonomy';
import { READINESS_STATUSES } from './workspace';

describe('demo-workspace', () => {
  it('builds a deterministic Australian enterprise assessment across all 9 jurisdictions and all 5 statuses', () => {
    const todayDate = '2026-11-15';
    const detail = buildDemoAssessmentDetail({ todayDate });

    expect(DEMO_ORG_NAME).toBe(
      'Southern Cross Financial & Legal Services Pty Ltd (Sample Workspace)',
    );
    expect(detail.assessment.title).toBe(DEMO_ASSESSMENT_TITLE);
    expect(detail.catalog.policies.length).toBe(18);
    expect(detail.responses.length).toBeGreaterThanOrEqual(28);

    const presentJurisdictions = new Set(detail.catalog.policies.map((p) => p.jurisdiction));
    for (const jur of JURISDICTIONS) {
      expect(presentJurisdictions.has(jur.key)).toBe(true);
    }

    const presentStatuses = new Set(detail.responses.map((r) => r.readinessStatus));
    for (const status of READINESS_STATUSES) {
      expect(presentStatuses.has(status)).toBe(true);
    }

    expect(detail.assessment.counts.total).toBe(detail.responses.length);
    expect(detail.assessment.counts.overdueGaps).toBe(2);
    expect(detail.assessment.counts.unacknowledgedDrifts).toBe(2);
    expect(detail.attestations.length).toBeGreaterThan(10);

    for (const response of detail.responses) {
      expect(response.controlRef).toMatch(/^CTRL-AI-\d{3}$/);
    }

    const serialized = JSON.stringify(detail);
    expect(serialized).not.toMatch(/\bNon-Compliant\b/i);
    expect(serialized).not.toMatch(/\bCompliant\b/);
  });

  it('hydrates live catalog hashes when available and falls back cleanly when offline', async () => {
    const hydratedHash = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const liveCatalog = {
      ...DEMO_FALLBACK_CATALOG,
      catalogVersion: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      policies: DEMO_FALLBACK_CATALOG.policies.map((policy) =>
        policy.id === 'federal-court-gpn-ai'
          ? { ...policy, sourceContentHash: hydratedHash }
          : policy,
      ),
    };

    const hydrated = buildDemoAssessmentDetail({
      catalog: liveCatalog,
      todayDate: '2026-11-15',
    });
    expect(hydrated.assessment.catalogVersion).toBe(liveCatalog.catalogVersion);
    const gpnPolicy = hydrated.catalog.policies.find((p) => p.id === 'federal-court-gpn-ai');
    expect(gpnPolicy?.sourceContentHash).toBe(hydratedHash);

    const offline = await loadDemoAssessmentDetail({
      todayDate: '2026-11-15',
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    expect(offline.catalog.policies.length).toBe(18);
    expect(offline.assessment.counts.unacknowledgedDrifts).toBe(2);
  });

  it('feeds cleanly into analytics metrics and executive HTML brief rendering', () => {
    const todayDate = '2026-11-15';
    const detail = buildDemoAssessmentDetail({ todayDate });
    const rows = buildTrackerRows({
      policies: detail.catalog.policies,
      ruleScopes: detail.catalog.ruleScopes,
      obligations: detail.catalog.obligations,
      responses: detail.responses,
      driftEvents: detail.driftEvents,
      todayDate,
    });
    const metrics = computeDashboardMetrics(rows, {
      policies: detail.catalog.policies,
      driftEvents: detail.driftEvents,
      todayDate,
    });

    expect(metrics.total).toBe(detail.responses.length);
    expect(metrics.overdueGapsCount).toBe(2);
    expect(metrics.unacknowledgedDriftsCount).toBe(2);
    expect(metrics.byLegalForce.length).toBeGreaterThanOrEqual(3);
    expect(metrics.byTheme.length).toBeGreaterThanOrEqual(5);

    const overlay = Object.fromEntries(
      detail.responses.map((item) => [
        item.obligationId,
        {
          readinessStatus: item.readinessStatus,
          ownerName: item.ownerName,
          controlNotes: item.controlNotes,
          evidenceLinks: item.evidenceLinks,
          dueDate: item.dueDate,
          attestedAt: item.attestedAt,
          attestedByEmail: item.attestedByEmail,
          controlRef: item.controlRef,
          priority: item.priority,
          remediationPlan: item.remediationPlan,
        },
      ]),
    );
    const doc = buildAuditPackDocument({
      catalog: detail.catalog,
      scope: {
        packKind: 'organisation_pack',
        audiences: detail.assessment.audiences,
        jurisdictions: detail.assessment.jurisdictions,
        policyIds: detail.assessment.selectedPolicyIds,
      },
      preparedFor: DEMO_ORG_NAME,
      packTitle: detail.assessment.title,
      responsesByObligationId: overlay,
      driftEvents: detail.driftEvents,
    });
    const html = renderAuditPackHtml(doc, { view: 'executive', todayDate });
    expect(html).toContain(DEMO_ORG_NAME.replace(/&/g, '&amp;'));
    expect(html).toContain(DEMO_ASSESSMENT_TITLE.replace(/&/g, '&amp;'));
  });
});
