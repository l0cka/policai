import { describe, expect, it } from 'vitest';
import {
  getGuideBySlug,
  getGuides,
  GUIDE_SLUGS,
  isGuideSlug,
  type GuideSlug,
} from '@/lib/guides';
import { AUDIT_URL } from '@/lib/site-nav';

const EXPECTED_AUDIT_URLS: Record<
  GuideSlug,
  { packUrl: string; demoUrl: string }
> = {
  'court-ai-rules': {
    packUrl: `${AUDIT_URL}/pack?pack=court`,
    demoUrl: `${AUDIT_URL}/demo?preset=court-ai-rules`,
  },
  'privacy-adm-app-1-7': {
    packUrl: `${AUDIT_URL}/pack?who=privacy_act_entity`,
    demoUrl: `${AUDIT_URL}/demo?preset=privacy-adm-app-1-7&tab=review`,
  },
  'financial-services-ai': {
    packUrl: `${AUDIT_URL}/pack?who=financial_services`,
    demoUrl: `${AUDIT_URL}/demo?preset=financial-services-ai`,
  },
  'government-ai-frameworks': {
    packUrl: `${AUDIT_URL}/pack?who=commonwealth_entity,state_entity`,
    demoUrl: `${AUDIT_URL}/demo?preset=government-ai-frameworks`,
  },
  'health-and-cyber-ai': {
    packUrl: `${AUDIT_URL}/pack?sector=health-cyber`,
    demoUrl: `${AUDIT_URL}/demo?preset=health-and-cyber-ai&tab=review`,
  },
};

describe('sector compliance guides catalog', () => {
  it('resolves all 5 sector slugs with non-empty live active instruments from data/policies.json', async () => {
    expect(GUIDE_SLUGS).toEqual([
      'court-ai-rules',
      'privacy-adm-app-1-7',
      'financial-services-ai',
      'government-ai-frameworks',
      'health-and-cyber-ai',
    ]);

    const guides = await getGuides({ auditCtaEnabled: true });
    expect(guides.map((guide) => guide.slug)).toEqual([...GUIDE_SLUGS]);

    for (const slug of GUIDE_SLUGS) {
      const detail = await getGuideBySlug(slug, { auditCtaEnabled: true });
      expect(detail).not.toBeNull();
      expect(detail!.instrumentCount).toBeGreaterThan(0);
      expect(detail!.instruments.length).toBe(detail!.instrumentCount);
      expect(detail!.sha256VerifiedCount).toBeGreaterThan(0);
      expect(detail!.sha256VerifiedCount).toBeLessThanOrEqual(
        detail!.instrumentCount,
      );
      expect(detail!.checklist.length).toBeGreaterThan(0);
      expect(detail!.faqs.length).toBeGreaterThan(0);
      expect(detail!.registerBoundaryNote.toLowerCase()).toContain(
        'not legal advice',
      );

      for (const instrument of detail!.instruments) {
        expect(['active', 'amended']).toContain(instrument.status);
        expect(instrument.sourceUrl).toMatch(/^https?:\/\//);
      }
    }
  });

  it('maps live court requirements for court-ai-rules and obligations for sector guides', async () => {
    const courtGuide = await getGuideBySlug('court-ai-rules', {
      auditCtaEnabled: true,
    });
    expect(courtGuide).not.toBeNull();
    expect(courtGuide!.courtRequirementCount).toBeGreaterThan(0);
    expect(courtGuide!.obligations.length).toBeGreaterThan(0);
    for (const obligation of courtGuide!.obligations) {
      expect(obligation.verificationStatus).toBe('verified');
      expect(obligation.quote.length).toBeGreaterThan(0);
      expect(obligation.locator.length).toBeGreaterThan(0);
    }

    const privacyGuide = await getGuideBySlug('privacy-adm-app-1-7', {
      auditCtaEnabled: true,
    });
    expect(privacyGuide).not.toBeNull();
    expect(
      privacyGuide!.instruments.some(
        (instrument) =>
          instrument.id ===
          'federal-privacy-and-other-legislation-amendment-act-2024',
      ),
    ).toBe(true);
    expect(privacyGuide!.obligations.length).toBeGreaterThan(0);

    const govGuide = await getGuideBySlug('government-ai-frameworks', {
      auditCtaEnabled: true,
    });
    expect(govGuide).not.toBeNull();
    expect(
      govGuide!.instruments.some(
        (instrument) =>
          instrument.id === 'policy-responsible-use-ai-government-v2',
      ),
    ).toBe(true);
    expect(
      govGuide!.instruments.some(
        (instrument) =>
          instrument.id === 'nsw-artificial-intelligence-assessment-framework',
      ),
    ).toBe(true);
    expect(govGuide!.obligations.length).toBeGreaterThan(0);
  });

  it('produces valid pre-scoped audit.policai.org URLs and respects auditCtaEnabled', async () => {
    for (const slug of GUIDE_SLUGS) {
      const enabled = await getGuideBySlug(slug, { auditCtaEnabled: true });
      expect(enabled?.auditCta).not.toBeNull();
      expect(enabled!.auditCta!.packUrl).toBe(EXPECTED_AUDIT_URLS[slug].packUrl);
      expect(enabled!.auditCta!.demoUrl).toBe(EXPECTED_AUDIT_URLS[slug].demoUrl);

      const packUrl = new URL(enabled!.auditCta!.packUrl);
      const demoUrl = new URL(enabled!.auditCta!.demoUrl);
      expect(packUrl.origin).toBe(AUDIT_URL);
      expect(demoUrl.origin).toBe(AUDIT_URL);
      expect(packUrl.pathname).toBe('/pack');
      expect(demoUrl.pathname).toBe('/demo');

      const disabled = await getGuideBySlug(slug, { auditCtaEnabled: false });
      expect(disabled?.auditCta).toBeNull();
    }

    const disabledList = await getGuides({ auditCtaEnabled: false });
    expect(disabledList.every((guide) => guide.auditCta === null)).toBe(true);
  });

  it('returns deterministic ordering across repeated resolutions', async () => {
    const firstList = await getGuides({ auditCtaEnabled: true });
    const secondList = await getGuides({ auditCtaEnabled: true });
    expect(firstList).toEqual(secondList);

    for (const slug of GUIDE_SLUGS) {
      const first = await getGuideBySlug(slug, { auditCtaEnabled: true });
      const second = await getGuideBySlug(slug, { auditCtaEnabled: true });
      expect(first?.instruments.map((item) => item.id)).toEqual(
        second?.instruments.map((item) => item.id),
      );
      expect(first?.obligations.map((item) => item.id)).toEqual(
        second?.obligations.map((item) => item.id),
      );
    }
  });

  it('rejects unknown slugs cleanly', async () => {
    expect(isGuideSlug('court-ai-rules')).toBe(true);
    expect(isGuideSlug('non-existent-guide')).toBe(false);
    expect(isGuideSlug('')).toBe(false);
    expect(isGuideSlug('__proto__')).toBe(false);

    expect(await getGuideBySlug('non-existent-guide')).toBeNull();
    expect(await getGuideBySlug('')).toBeNull();
    expect(await getGuideBySlug('__proto__')).toBeNull();
  });
});
