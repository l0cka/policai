import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { GUIDE_SPOT_IMAGES, SectorIcon } from '@/components/guides/SectorIcon';
import { MetricStrip, PageIntro } from '@/components/layout';
import { StatusPill } from '@/components/policy-indicators';
import { formatPolicyDate } from '@/lib/format-policy-date';
import {
  getGuideBySlug,
  getGuides,
  GUIDE_SLUGS,
  type GuideDetail,
} from '@/lib/guides';
import type { ObligationModality } from '@/lib/obligations';
import {
  metaDescription,
  pageAlternates,
  pageSocialMeta,
  SITE_NAME,
  SITE_URL,
} from '@/lib/site-seo';
import {
  getJurisdictionName,
  getPolicyTypeName,
  getPrimaryPolicyDate,
} from '@/types';
import '../guides.css';

export const revalidate = 3600;

const MODALITY_LABELS: Record<ObligationModality, string> = {
  must: 'Must',
  must_not: 'Must not',
  should: 'Should',
  should_not: 'Should not',
  may: 'May',
  will: 'Will',
  prohibited: 'Prohibited',
};

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return GUIDE_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const guide = await getGuideBySlug(slug);
  if (!guide) return { title: 'Guide not found' };
  const description = metaDescription(guide.description);
  const path = `/guides/${guide.slug}`;
  return {
    title: guide.title,
    description,
    alternates: pageAlternates(path),
    ...pageSocialMeta({
      title: guide.title,
      description,
      path,
    }),
  };
}

function guideDetailJsonLd(guide: GuideDetail): string {
  const url = `${SITE_URL}/guides/${guide.slug}`;
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        '@id': `${url}#guide`,
        headline: guide.title,
        description: guide.description,
        url,
        inLanguage: 'en-AU',
        articleSection: guide.sectorLabel,
        publisher: {
          '@type': 'Organization',
          name: SITE_NAME,
          url: SITE_URL,
        },
        citation: guide.instruments.map(
          (instrument) => `${SITE_URL}/policies/${instrument.id}`,
        ),
      },
      {
        '@type': 'FAQPage',
        mainEntity: guide.faqs.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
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
          {
            '@type': 'ListItem',
            position: 3,
            name: guide.shortTitle,
            item: url,
          },
        ],
      },
    ],
  }).replace(/</g, '\\u003c');
}

export default async function GuideDetailPage({ params }: Params) {
  const { slug } = await params;
  const [guide, allGuides] = await Promise.all([
    getGuideBySlug(slug),
    getGuides(),
  ]);
  if (!guide) notFound();

  const siblingGuides = allGuides.filter((item) => item.slug !== guide.slug);

  return (
    <article className="guides-shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: guideDetailJsonLd(guide) }}
      />

      <nav aria-label="Breadcrumb" className="guide-breadcrumb">
        <Link href="/">Register</Link>
        <span aria-hidden="true">/</span>
        <Link href="/guides">Sector guides</Link>
        <span aria-hidden="true">/</span>
        <span className="guide-breadcrumb-current">{guide.shortTitle}</span>
      </nav>

      <PageIntro
        title={guide.title}
        meta={
          <MetricStrip
            metrics={[
              { value: guide.instrumentCount, label: 'active instruments' },
              { value: guide.sha256VerifiedCount, label: 'SHA-256 verified' },
              ...(guide.courtRequirementCount > 0
                ? [
                    {
                      value: guide.courtRequirementCount,
                      label: 'verified court requirements',
                    },
                  ]
                : [
                    {
                      value: guide.obligationCount,
                      label:
                        guide.obligationCount === 1
                          ? 'obligation excerpt'
                          : 'obligation excerpts',
                    },
                  ]),
              {
                value: guide.jurisdictions.length,
                label:
                  guide.jurisdictions.length === 1
                    ? getJurisdictionName(guide.jurisdictions[0])
                    : 'jurisdictions',
              },
            ]}
          />
        }
        description={guide.description}
        actions={
          guide.auditCta ? (
            <a
              href={guide.auditCta.packUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="guide-btn-primary"
            >
              {guide.auditCta.packLabel}
            </a>
          ) : undefined
        }
      />

      <div className="guides-container">
        <p role="note" className="guides-notice">
          {guide.registerBoundaryNote}
        </p>

        <div className="guide-detail-layout">
          <div className="guide-detail-main">
            <section className="guide-section" aria-labelledby="executive-summary">
              <div className="guide-section-header">
                <h2 id="executive-summary" tabIndex={-1} className="guide-section-heading">
                  Executive summary
                </h2>
                <p className="guide-section-meta">Audience: {guide.audience}</p>
              </div>
              <div className="guide-prose">
                {guide.executiveSummary.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </section>

            <section className="guide-section" aria-labelledby="primary-instruments">
              <div className="guide-section-header">
                <h2 id="primary-instruments" tabIndex={-1} className="guide-section-heading">
                  Live key primary instruments
                </h2>
                <p className="guide-section-meta">
                  {guide.instrumentCount} active · {guide.sha256VerifiedCount} SHA-256 verified
                </p>
              </div>

              <div className="guide-instrument-list">
                {guide.instruments.map((instrument) => {
                  const primaryDate = getPrimaryPolicyDate({
                    dates: instrument.dates,
                    effectiveDate: instrument.effectiveDate,
                  });
                  return (
                    <div key={instrument.id} className="guide-instrument-row">
                      <div className="guide-instrument-top">
                        <h3 className="guide-instrument-title">
                          <Link href={`/policies/${instrument.id}`}>
                            {instrument.title}
                          </Link>
                        </h3>
                        <div className="guide-instrument-badges">
                          <StatusPill
                            status={instrument.status}
                            dates={instrument.dates}
                          />
                          <span className="guide-chip">
                            {getJurisdictionName(instrument.jurisdiction)}
                          </span>
                          <span className="guide-chip">
                            {getPolicyTypeName(instrument.type)}
                          </span>
                        </div>
                      </div>

                      <p className="guide-instrument-desc">
                        {instrument.description}
                      </p>

                      <div className="guide-instrument-footer">
                        <span>
                          {formatPolicyDate(primaryDate, { short: true })}
                        </span>
                        {instrument.agencies.length > 0 ? (
                          <span>{instrument.agencies.join(' · ')}</span>
                        ) : null}
                        {instrument.contentHash ? (
                          <span
                            className="guide-hash"
                            title={`SHA-256 ${instrument.contentHash}`}
                          >
                            SHA-256 {instrument.contentHash.slice(0, 12)}
                          </span>
                        ) : null}
                        <Link
                          href={`/policies/${instrument.id}`}
                          className="guide-inline-link"
                        >
                          Register record
                        </Link>
                        <a
                          href={instrument.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="guide-inline-link"
                        >
                          Official source
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="guide-section" aria-labelledby="primary-obligations">
              <div className="guide-section-header">
                <h2 id="primary-obligations" tabIndex={-1} className="guide-section-heading">
                  Primary-sourced obligations
                </h2>
                <p className="guide-section-meta">
                  {guide.courtRequirementCount > 0
                    ? `Showing ${guide.obligations.length} of ${guide.courtRequirementCount} verified court requirements`
                    : `${guide.obligations.length} ${guide.obligations.length === 1 ? 'obligation' : 'obligations'} bound to live SHA-256 hashes`}
                </p>
              </div>

              {guide.obligations.length > 0 ? (
                <div className="guide-obligation-list">
                  {guide.obligations.map((obligation) => (
                    <article key={obligation.id} className="guide-obligation-card">
                      <div className="guide-obligation-head">
                        <span className="guide-modality">
                          {MODALITY_LABELS[obligation.modality]}
                        </span>
                        <span className="guide-chip">
                          {getJurisdictionName(obligation.jurisdiction)}
                        </span>
                        <span
                          className={
                            obligation.verificationStatus === 'verified'
                              ? 'guide-chip guide-chip-verified'
                              : 'guide-chip guide-chip-pending'
                          }
                        >
                          {obligation.verificationStatus === 'verified'
                            ? 'Verified'
                            : 'Primary-source excerpt · pending review'}
                        </span>
                      </div>

                      <p className="guide-obligation-action">{obligation.action}</p>
                      <p className="guide-obligation-actor">
                        Applies to: {obligation.actor} ·{' '}
                        <Link
                          href={`/policies/${obligation.policyId}`}
                          className="guide-inline-link"
                        >
                          {obligation.policyTitle}
                        </Link>
                      </p>

                      <blockquote className="guide-quote">
                        “{obligation.quote}”
                        <cite>
                          {obligation.locator} ·{' '}
                          <a
                            href={obligation.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="guide-inline-link"
                          >
                            Official source
                          </a>
                        </cite>
                      </blockquote>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="guide-empty-box">
                  Structured clause-level obligations for this sector are being
                  extracted against verified primary sources. Inspect the live
                  instruments above or run the{' '}
                  <Link href="/rule-finder" className="guide-inline-link">
                    AI rule finder
                  </Link>{' '}
                  for applicability matching.
                </div>
              )}

              {guide.courtRequirementCount > guide.obligations.length ? (
                <p className="guide-section-meta">
                  Inspect all {guide.courtRequirementCount} verified requirements on
                  the{' '}
                  <Link href="/courts" className="guide-inline-link">
                    Australian courts index
                  </Link>
                  {guide.auditCta ? (
                    <>
                      {' '}
                      or export the full set in a{' '}
                      <a
                        href={guide.auditCta.packUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="guide-inline-link"
                      >
                        Court AI Audit Pack
                      </a>
                      .
                    </>
                  ) : (
                    '.'
                  )}
                </p>
              ) : null}
            </section>

            <section className="guide-section" aria-labelledby="readiness-checklist">
              <div className="guide-section-header">
                <h2 id="readiness-checklist" tabIndex={-1} className="guide-section-heading">
                  Practical readiness checklist
                </h2>
                <p className="guide-section-meta">
                  {guide.checklist.length} readiness checks
                </p>
              </div>
              <ol className="guide-checklist">
                {guide.checklist.map((item) => (
                  <li key={item.title} className="guide-checklist-item">
                    <div>
                      <h3 className="guide-checklist-title">{item.title}</h3>
                      <p className="guide-checklist-detail">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section className="guide-section" aria-labelledby="guide-faqs">
              <div className="guide-section-header">
                <h2 id="guide-faqs" tabIndex={-1} className="guide-section-heading">
                  Common readiness questions
                </h2>
              </div>
              <dl className="guide-faq-list">
                {guide.faqs.map((faq) => (
                  <div key={faq.question} className="guide-faq-item">
                    <dt>{faq.question}</dt>
                    <dd>{faq.answer}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          <aside className="guide-detail-aside" aria-label="Guide actions and navigation">
            <figure className="guide-aside-spot">
              <div className="guide-aside-spot-frame">
                <Image
                  src={GUIDE_SPOT_IMAGES[guide.slug].src}
                  alt={GUIDE_SPOT_IMAGES[guide.slug].alt}
                  width={440}
                  height={328}
                  unoptimized
                />
              </div>
              <figcaption className="guide-aside-spot-caption">
                <SectorIcon slug={guide.slug} size={18} className="guide-sector-icon" />
                <span>{guide.sectorLabel}</span>
              </figcaption>
            </figure>

            {guide.auditCta ? (
              <section className="guide-cta-card" aria-labelledby="guide-audit-cta">
                <span className="guide-eyebrow">Policai Audit</span>
                <h2 id="guide-audit-cta">{guide.auditCta.heading}</h2>
                <p>{guide.auditCta.description}</p>
                <div className="guide-cta-stack">
                  <a
                    href={guide.auditCta.packUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="guide-btn-primary"
                  >
                    {guide.auditCta.packLabel}
                  </a>
                  <a
                    href={guide.auditCta.demoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="guide-btn-secondary"
                  >
                    {guide.auditCta.demoLabel}
                  </a>
                </div>
              </section>
            ) : null}

            <nav className="guide-aside-card" aria-label="On this page">
              <h2>On this page</h2>
              <ul className="guide-aside-list">
                <li>
                  <a href="#executive-summary">Executive summary</a>
                </li>
                <li>
                  <a href="#primary-instruments">
                    Live key primary instruments ({guide.instrumentCount})
                  </a>
                </li>
                <li>
                  <a href="#primary-obligations">Primary-sourced obligations</a>
                </li>
                <li>
                  <a href="#readiness-checklist">Practical readiness checklist</a>
                </li>
                <li>
                  <a href="#guide-faqs">Common readiness questions</a>
                </li>
              </ul>
            </nav>

            <nav className="guide-aside-card" aria-label="Other sector guides">
              <h2>Other sector guides</h2>
              <ul className="guide-aside-list">
                {siblingGuides.map((sibling) => (
                  <li key={sibling.slug}>
                    <Link href={`/guides/${sibling.slug}`}>
                      {sibling.shortTitle} ({sibling.instrumentCount})
                    </Link>
                  </li>
                ))}
                <li>
                  <Link href="/guides">All sector guides</Link>
                </li>
              </ul>
            </nav>
          </aside>
        </div>
      </div>
    </article>
  );
}
