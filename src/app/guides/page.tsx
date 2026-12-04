import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { GUIDE_SPOT_IMAGES, SectorIcon } from '@/components/guides/SectorIcon';
import { MetricStrip, PageIntro } from '@/components/layout';
import { getGuides } from '@/lib/guides';
import { AUDIT_CTA_ENABLED, AUDIT_URL } from '@/lib/site-nav';
import { pageAlternates, pageSocialMeta, SITE_NAME, SITE_URL } from '@/lib/site-seo';
import { getJurisdictionName } from '@/types';
import './guides.css';

export const revalidate = 3600;

const GUIDES_TITLE = 'Australian AI Sector Compliance Guides';
const GUIDES_DESCRIPTION =
  'Primary-source Australian AI register guides for courts, Privacy Act APP 1.7–1.9 automated decision-making, financial services (APRA/ASIC), government frameworks (DTA and states), and health/cyber security (ASD/ACSC).';

export const metadata: Metadata = {
  title: GUIDES_TITLE,
  description: GUIDES_DESCRIPTION,
  alternates: pageAlternates('/guides'),
  ...pageSocialMeta({
    title: GUIDES_TITLE,
    description: GUIDES_DESCRIPTION,
    path: '/guides',
  }),
};

function guidesCollectionJsonLd(
  guides: Awaited<ReturnType<typeof getGuides>>,
): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${SITE_URL}/guides#collection`,
        name: GUIDES_TITLE,
        description: GUIDES_DESCRIPTION,
        url: `${SITE_URL}/guides`,
        inLanguage: 'en-AU',
        isPartOf: { '@id': `${SITE_URL}/#website` },
        publisher: {
          '@type': 'Organization',
          name: SITE_NAME,
          url: SITE_URL,
        },
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: guides.map((guide, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: guide.title,
            url: `${SITE_URL}/guides/${guide.slug}`,
          })),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Register',
            item: SITE_URL,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Sector Guides',
            item: `${SITE_URL}/guides`,
          },
        ],
      },
    ],
  }).replace(/</g, '\\u003c');
}

export default async function GuidesIndexPage() {
  const guides = await getGuides();
  const totalMatches = guides.reduce((sum, guide) => sum + guide.instrumentCount, 0);
  const totalSha256 = guides.reduce((sum, guide) => sum + guide.sha256VerifiedCount, 0);
  const totalCourtReqs = guides.reduce((sum, guide) => sum + guide.courtRequirementCount, 0);

  return (
    <div className="guides-shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: guidesCollectionJsonLd(guides) }}
      />
      <PageIntro
        title="Sector compliance guides"
        meta={
          <MetricStrip
            metrics={[
              { value: guides.length, label: 'sector guides' },
              { value: totalMatches, label: 'active instrument mappings' },
              { value: totalSha256, label: 'SHA-256 verified' },
              { value: totalCourtReqs, label: 'verified court requirements' },
            ]}
          />
        }
        description="Primary-source Australian AI register intelligence and readiness mapping by sector. Every guide pulls live active instruments and verbatim obligations directly from the verified Policai register."
        actions={
          AUDIT_CTA_ENABLED ? (
            <a
              href={`${AUDIT_URL}/pack`}
              target="_blank"
              rel="noopener noreferrer"
              className="guide-btn-primary"
            >
              Build an Audit Pack
            </a>
          ) : undefined
        }
      />

      <div className="guides-container">
        <p role="note" className="guides-notice">
          Register intelligence and readiness mapping only — not legal advice. Every instrument links
          directly to its official primary source and Policai register record. Confirm current text
          and seek qualified Australian legal advice before relying on any instrument for compliance
          decisions.
        </p>

        <div className="guides-grid">
          {guides.map((guide) => {
            const spot = GUIDE_SPOT_IMAGES[guide.slug];
            return (
              <article key={guide.slug} className="guide-card">
                <div className="guide-card-top">
                  <div className="guide-card-header-row">
                    <div className="guide-card-heading-group">
                      <span className="guide-eyebrow-row">
                        <SectorIcon slug={guide.slug} size={20} className="guide-sector-icon" />
                        <span className="guide-eyebrow">{guide.sectorLabel}</span>
                      </span>
                      <h2 className="guide-card-title">
                        <Link href={`/guides/${guide.slug}`}>{guide.title}</Link>
                      </h2>
                    </div>
                    <Link
                      href={`/guides/${guide.slug}`}
                      className="guide-spot-thumb"
                      tabIndex={-1}
                      aria-hidden="true"
                    >
                      <Image
                        src={spot.src}
                        alt=""
                        width={120}
                        height={90}
                        unoptimized
                      />
                    </Link>
                  </div>
                  <p className="guide-card-description">{guide.description}</p>
                  <p className="guide-card-audience">
                    <strong>Built for:</strong> {guide.audience}
                  </p>
                </div>

              <div>
                <dl className="guide-stats">
                  <div className="guide-stat">
                    <dd>{guide.instrumentCount}</dd>
                    <dt>active instruments</dt>
                  </div>
                  <div className="guide-stat">
                    <dd>{guide.sha256VerifiedCount}</dd>
                    <dt>SHA-256 verified</dt>
                  </div>
                  {guide.courtRequirementCount > 0 ? (
                    <div className="guide-stat">
                      <dd>{guide.courtRequirementCount}</dd>
                      <dt>verified court requirements</dt>
                    </div>
                  ) : (
                    <div className="guide-stat">
                      <dd>{guide.obligationCount}</dd>
                      <dt>{guide.obligationCount === 1 ? 'obligation mapped' : 'obligations mapped'}</dt>
                    </div>
                  )}
                  <div className="guide-stat">
                    <dd>{guide.jurisdictions.length}</dd>
                    <dt>
                      {guide.jurisdictions.length === 1
                        ? getJurisdictionName(guide.jurisdictions[0])
                        : 'jurisdictions'}
                    </dt>
                  </div>
                </dl>

                <div className="guide-card-actions">
                  <Link href={`/guides/${guide.slug}`} className="guide-btn-primary">
                    Read guide
                  </Link>
                  {guide.auditCta ? (
                    <a
                      href={guide.auditCta.packUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="guide-btn-secondary"
                    >
                      {guide.auditCta.packLabel}
                    </a>
                  ) : null}
                </div>
              </div>
            </article>
            );
          })}
        </div>

        {AUDIT_CTA_ENABLED ? (
          <section className="guides-funnel-banner" aria-labelledby="guides-audit-banner">
            <div>
              <span className="guide-eyebrow">Policai Audit</span>
              <h2 id="guides-audit-banner" className="guides-funnel-title">
                Turn register tracking into a SHA-256-provenanced Audit Pack
              </h2>
              <p className="guides-funnel-copy">
                Freeze the exact active Australian instruments, verbatim clause pinpoints, and source
                hashes for your organisation or litigation practice. Download print-ready board
                summaries, structured CSV/JSON exports, or monitor ongoing regulatory drift in a
                live Audit workspace.
              </p>
            </div>
            <div className="guides-funnel-actions">
              <a
                href={`${AUDIT_URL}/pack`}
                target="_blank"
                rel="noopener noreferrer"
                className="guide-btn-primary"
              >
                Configure an Audit Pack
              </a>
              <a
                href={`${AUDIT_URL}/demo`}
                target="_blank"
                rel="noopener noreferrer"
                className="guide-btn-secondary"
              >
                Explore the Audit demo
              </a>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
