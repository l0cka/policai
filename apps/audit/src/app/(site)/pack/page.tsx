import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import {
  IconAlertOctagon,
  IconArrowRight,
  IconCheckCircle,
  IconClock,
  IconDownload,
  IconFileText,
  IconShield,
} from '@/components/icons';
import { PageIntro } from '@/components/layout/PageIntro';
import { formatAuditDate } from '@/components/packs/pack-explorer-helpers';
import { PackScopeBuilder } from '@/components/packs/PackScopeBuilder';
import { fetchAuditCatalog, parseScopeParams, type AuditCatalog } from '@/lib/catalog';
import { withDbTransaction } from '@/lib/db';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';
import {
  fulfillPaidCheckoutSession,
  getPaidPackByToken,
  type PaidPackLookupResult,
} from '@/lib/pack-fulfillment';
import { PACK_PRODUCTS } from '@/lib/pricing';
import { allowCheckoutRequest } from '@/lib/rate-limit';
import {
  isValidCheckoutSessionId,
  resolvePackTokenSecret,
  retrieveCheckoutSession,
} from '@/lib/stripe';
import '@/components/packs/packs.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Audit packs',
  description:
    'Configure and generate a SHA-256-verified Australian AI Court or Organisation Audit Pack with interactive Web Pack Explorer and print-ready board brief.',
};

export default async function PackPreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      for (const item of value) query.append(key, item);
    } else if (value) {
      query.set(key, value);
    }
  }

  const purchased = query.get('purchased') === '1';
  const sessionId = query.get('session_id')?.trim() ?? '';

  if (purchased && sessionId) {
    let downloadToken: string | null = null;
    let claimError: string | null = null;
    let packDetails: Extract<PaidPackLookupResult, { status: 'ok' }> | null = null;

    try {
      const requestHeaders = await headers();
      if (!(await allowCheckoutRequest(requestHeaders, 'pack-claim'))) {
        claimError = 'Too many pack claim attempts. Wait a moment and refresh this page.';
      } else if (!isValidCheckoutSessionId(sessionId)) {
        claimError =
          'Invalid checkout session reference. Use the link in your receipt email or contact audit@policai.org.';
      } else {
        const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
        if (!secretKey) {
          console.error('STRIPE_SECRET_KEY is not configured for pack claim.');
          claimError =
            'Unable to claim your Audit Pack right now. Refresh in a moment or contact audit@policai.org.';
        } else {
          const session = await retrieveCheckoutSession(sessionId, secretKey);
          if (session.mode !== 'payment' || session.paymentStatus !== 'paid') {
            claimError =
              'Payment has not completed yet. Refresh in a moment to claim your pack.';
          } else {
            const catalog = await fetchAuditCatalog();
            const tokenSecret = resolvePackTokenSecret();
            const outcome = await withDbTransaction(async (dbQuery) => {
              const fulfilled = await fulfillPaidCheckoutSession({
                query: dbQuery,
                session: {
                  sessionId: session.id,
                  purchaserEmail: session.customerEmail || 'buyer@policai.org',
                  metadata: session.metadata,
                },
                catalog,
                tokenSecret,
              });
              const lookup = fulfilled.token
                ? await getPaidPackByToken(dbQuery, fulfilled.token)
                : null;
              return { fulfilled, lookup };
            });
            downloadToken = outcome.fulfilled.token;
            if (outcome.lookup?.status === 'ok') {
              packDetails = outcome.lookup;
            }
            if (!downloadToken) {
              claimError =
                'This Audit Pack was already issued under an earlier download link. Use the link in your receipt email or contact audit@policai.org.';
            }
          }
        }
      }
    } catch (error) {
      console.error('Pack claim error:', error);
      claimError =
        'Unable to claim your Audit Pack right now. Refresh in a moment, use the link in your receipt email, or contact audit@policai.org.';
    }

    const encodedToken = downloadToken ? encodeURIComponent(downloadToken) : null;
    const product = packDetails ? PACK_PRODUCTS[packDetails.packKind] : null;

    return (
      <section>
        <PageIntro
          eyebrow="Purchase confirmed"
          title="Your audit pack is ready."
          lead={
            downloadToken
              ? 'Your primary-sourced Australian AI obligation snapshot has been frozen with SHA-256 provenance and is ready to inspect online or download in four formats.'
              : 'We could not automatically claim your Audit Pack link for this session.'
          }
          actions={
            encodedToken ? (
              <Link href={`/packs/${encodedToken}`} className="btn">
                <span>Open the pack explorer</span>
                <IconArrowRight size={16} />
              </Link>
            ) : (
              <Link href="/pack" className="btn btn-secondary">
                Back to the pack builder
              </Link>
            )
          }
        />

        {encodedToken ? (
          <>
            <div className="pack-confirm-grid">
              <article className="pack-confirm-hero">
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <IconCheckCircle size={20} style={{ color: 'var(--readiness-evidence)' }} />
                  <p className="page-eyebrow" style={{ color: 'var(--readiness-evidence)' }}>
                    Pack explorer, active for 90 days
                  </p>
                </div>

                <h2 className="record-title">
                  {packDetails?.document.packTitle ?? 'Pack explorer'}
                </h2>

                <p className="pack-kind-desc">
                  Search obligations, cross-filter by Australian jurisdiction, legal force,
                  modality, and theme, inspect verbatim source quotes and SHA-256 pinpoints, and
                  print a clean executive board summary directly from your browser.
                </p>

                {packDetails ? (
                  <dl className="pack-checkout-summary">
                    <div className="pack-checkout-summary-row">
                      <dt>Prepared for</dt>
                      <dd>{packDetails.purchaserEmail}</dd>
                    </div>
                    <div className="pack-checkout-summary-row">
                      <dt>Scope frozen</dt>
                      <dd>
                        {packDetails.document.policies.length} instruments ·{' '}
                        {packDetails.document.obligations.length} structured obligations
                      </dd>
                    </div>
                    <div className="pack-checkout-summary-row">
                      <dt>Pinned catalog SHA-256</dt>
                      <dd>{packDetails.document.catalogVersion.slice(0, 16)}…</dd>
                    </div>
                    <div className="pack-checkout-summary-row">
                      <dt>Hosted access expires</dt>
                      <dd>{formatAuditDate(packDetails.expiresAt)}</dd>
                    </div>
                  </dl>
                ) : null}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                  <Link href={`/packs/${encodedToken}`} className="btn">
                    <span>Open the pack explorer</span>
                    <IconArrowRight size={16} />
                  </Link>
                  <a
                    href={`/api/packs/${encodedToken}?format=html&view=summary`}
                    className="btn btn-secondary"
                  >
                    <IconFileText size={15} />
                    <span>Board summary print view</span>
                  </a>
                </div>
              </article>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                <article className="card">
                  <div>
                    <p className="page-eyebrow">Direct file downloads</p>
                    <h2 className="section-title" style={{ marginTop: 'var(--space-1)' }}>
                      Save local copies now
                    </h2>
                    <p className="field-hint" style={{ marginTop: 'var(--space-1)' }}>
                      All four formats reflect the exact frozen SHA-256 snapshot and remain active
                      for 90 days.
                    </p>
                  </div>
                  <div className="pack-confirm-downloads">
                    <a
                      href={`/api/packs/${encodedToken}?format=html`}
                      className="btn btn-secondary btn-sm"
                    >
                      <IconDownload size={14} />
                      <span>Full HTML / PDF</span>
                    </a>
                    <a
                      href={`/api/packs/${encodedToken}?format=csv`}
                      className="btn btn-secondary btn-sm"
                    >
                      <IconDownload size={14} />
                      <span>Structured CSV</span>
                    </a>
                    <a
                      href={`/api/packs/${encodedToken}?format=md`}
                      className="btn btn-secondary btn-sm"
                    >
                      <IconDownload size={14} />
                      <span>Markdown</span>
                    </a>
                    <a
                      href={`/api/packs/${encodedToken}?format=json`}
                      className="btn btn-secondary btn-sm"
                    >
                      <IconDownload size={14} />
                      <span>JSON</span>
                    </a>
                  </div>
                </article>

                <article className="pack-credit-card">
                  <p className="page-eyebrow">30-day 100% upgrade credit</p>
                  <h2 className="section-title">Upgrade to a drift-monitored workspace</h2>
                  {packDetails?.creditPromoCode ? (
                    <div className="pack-promo-box" style={{ padding: 'var(--space-3)' }}>
                      <span className="label">Credit promo code</span>
                      <code className="pack-promo-code">{packDetails.creditPromoCode}</code>
                      <span
                        className="field-hint"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                      >
                        <IconClock size={12} />
                        <span>Valid until {formatAuditDate(packDetails.creditExpiresAt)}</span>
                      </span>
                    </div>
                  ) : (
                    <p className="pack-kind-desc">
                      100% of your {product ? product.displayPrice : 'pack fee'} can be credited
                      toward a Practitioner or Team workspace subscription within 30 days
                      {packDetails
                        ? ` (before ${formatAuditDate(packDetails.creditExpiresAt)})`
                        : ''}
                      .
                    </p>
                  )}
                  <Link
                    href="/login?redirectTo=%2Fworkspaces%3Fupgrade%3D1"
                    className="btn btn-secondary btn-sm"
                  >
                    <span>Activate a workspace</span>
                    <IconArrowRight size={14} />
                  </Link>
                </article>
              </div>
            </div>

            <div className="audit-banner" style={{ marginTop: 'var(--space-6)', display: 'flex', gap: '0.75rem' }}>
              <IconShield
                size={18}
                style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }}
              />
              <p style={{ margin: 0, fontSize: 'var(--type-small)' }}>{NON_LEGAL_ADVICE_NOTICE}</p>
            </div>
          </>
        ) : (
          <div className="audit-banner audit-banner--alarm" style={{ display: 'flex', gap: '0.75rem' }}>
            <IconAlertOctagon
              size={18}
              style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--alarm)' }}
            />
            <div>
              <p style={{ margin: 0 }}>{claimError}</p>
              <p className="field-hint" style={{ marginTop: 'var(--space-2)' }}>
                Need help locating your receipt or download link? Contact{' '}
                <a href="mailto:audit@policai.org">audit@policai.org</a>.
              </p>
            </div>
          </div>
        )}
      </section>
    );
  }

  const scope = parseScopeParams(query);
  let catalog: AuditCatalog | null = null;
  let catalogError: string | null = null;

  try {
    catalog = await fetchAuditCatalog();
  } catch (error) {
    catalogError = error instanceof Error ? error.message : 'Unable to load Policai catalog';
  }

  return (
    <section>
      <PageIntro
        eyebrow="One-off verified deliverables"
        title="Build an Australian AI audit pack"
        lead="Configure your jurisdiction and audience scope, inspect live primary-sourced coverage across all nine Australian jurisdictions, and generate a SHA-256-provenanced snapshot with interactive Web Explorer and print-ready board exports."
        actions={
          <>
            <Link href="/demo" className="btn btn-secondary btn-sm">
              <span>Open the sample workspace</span>
              <IconArrowRight size={14} />
            </Link>
            <Link href="/workspaces" className="btn btn-ghost btn-sm">
              Open workspaces
            </Link>
          </>
        }
      />

      <PackScopeBuilder catalog={catalog} catalogError={catalogError} initialScope={scope} />
    </section>
  );
}
