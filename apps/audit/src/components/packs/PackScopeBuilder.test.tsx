import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PackExplorer } from '@/components/packs/PackExplorer';
import { PackScopeBuilder } from '@/components/packs/PackScopeBuilder';
import { AssessmentWorkbench } from '@/components/workbench/AssessmentWorkbench';
import { buildDemoAiSystems } from '@/lib/demo-ai-systems-fixture';
import { buildDemoReviewData } from '@/lib/demo-review-fixture';
import {
  buildDemoAssessmentDetail,
  DEMO_ACTOR_EMAIL,
  DEMO_FALLBACK_CATALOG,
  DEMO_ORG_NAME,
} from '@/lib/demo-workspace';
import { buildAuditPackDocument } from '@/lib/export-pack';

describe('PackScopeBuilder, PackExplorer, and AssessmentWorkbench UX flows', () => {
  it('clarifies that Court Pack jurisdiction pills are a preview filter while checkout includes all 9 jurisdictions', () => {
    const html = renderToStaticMarkup(
      <PackScopeBuilder
        catalog={DEMO_FALLBACK_CATALOG}
        initialScope={{
          packKind: 'court_pack',
          jurisdictions: ['nsw'],
          audiences: [],
          policyIds: [],
        }}
      />,
    );

    expect(html).toContain('Preview filter — Court Pack includes all 9 Australian jurisdictions');
    expect(html).toContain('All Australian courts &amp; tribunals');
  });

  it('carries Pack scope and purchaser email on the PackExplorer workspace upgrade link', () => {
    const doc = buildAuditPackDocument({
      catalog: DEMO_FALLBACK_CATALOG,
      scope: {
        packKind: 'organisation_pack',
        audiences: ['privacy_act_entity'],
        jurisdictions: ['nsw', 'vic'],
        policyIds: [],
        themes: ['cyber-security'],
      },
      preparedFor: 'gc@harbour.com.au',
      packTitle: 'Harbour Privacy Pack',
      generatedAt: '2026-12-04T00:00:00.000Z',
    });

    const html = renderToStaticMarkup(
      <PackExplorer
        token="tok_1234567890"
        document={doc}
        packKind="organisation_pack"
        purchaserEmail="gc@harbour.com.au"
        createdAt="2026-12-04T00:00:00.000Z"
        expiresAt="2027-03-04T00:00:00.000Z"
        creditPromoCode="CREDIT100"
        creditExpiresAt="2027-01-03T00:00:00.000Z"
      />,
    );

    const upgradeMatch = html.match(/href="(\/login\?[^"]+)"[^>]*><span>Upgrade to a workspace<\/span>/);
    expect(upgradeMatch).not.toBeNull();
    const rawHref = upgradeMatch![1].replace(/&amp;/g, '&');
    const loginUrl = new URL(rawHref, 'https://audit.policai.org');
    expect(loginUrl.searchParams.get('email')).toBe('gc@harbour.com.au');
    const redirectTarget = new URL(
      loginUrl.searchParams.get('redirectTo') ?? '',
      'https://audit.policai.org',
    );
    expect(redirectTarget.pathname).toBe('/workspaces');
    expect(redirectTarget.searchParams.get('upgrade')).toBe('1');
    expect(redirectTarget.searchParams.get('who')).toBe('privacy_act_entity');
    expect(redirectTarget.searchParams.get('j')).toBe('nsw,vic');
    expect(redirectTarget.searchParams.get('title')).toBe('Harbour Privacy Pack');
  });

  it('renders the 5-step first-run workflow bar and exposes Org custom rules toggle inside workspace Document Review', () => {
    const detail = buildDemoAssessmentDetail({ todayDate: '2026-12-04' });
    const reviewData = buildDemoReviewData(detail.catalog);
    const systems = buildDemoAiSystems(
      detail,
      reviewData.reviews.map((r) => r.id),
    );

    const html = renderToStaticMarkup(
      <AssessmentWorkbench
        mode="workspace"
        orgName={DEMO_ORG_NAME}
        actorRole="auditor"
        actorEmail={DEMO_ACTOR_EMAIL}
        detail={detail}
        initialTab="review"
        initialReviews={reviewData.reviews}
        initialCustomRules={reviewData.customRules}
        initialAiSystems={systems}
      />,
    );

    expect(html).toContain('1. Track obligations');
    expect(html).toContain('2. Map AI systems');
    expect(html).toContain('3. Triage draft docs');
    expect(html).toContain('4. Close gaps &amp; drift');
    expect(html).toContain('5. Export brief');
    expect(html).toContain('Org custom rules (3)');
  });
});
