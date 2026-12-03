import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { IconArrowRight, IconClock, IconShield } from '@/components/icons';
import { PageIntro } from '@/components/layout/PageIntro';
import { formatAuditDate, formatAuditDateTime } from '@/components/packs/pack-explorer-helpers';
import { PackExplorer } from '@/components/packs/PackExplorer';
import { withDb } from '@/lib/db';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';
import { getPaidPackByToken } from '@/lib/pack-fulfillment';
import { PACK_PRODUCTS } from '@/lib/pricing';
import '@/components/packs/packs.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  title: 'Audit Pack Explorer | Policai Audit',
};

export default async function PaidPackExplorerPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!token || token.trim().length < 20) {
    notFound();
  }

  const nowMs = Date.now();
  const result = await withDb((query) => getPaidPackByToken(query, token, nowMs));

  if (result.status === 'not_found') {
    notFound();
  }

  if (result.status === 'expired') {
    const product = PACK_PRODUCTS[result.packKind];
    return (
      <section>
        <PageIntro
          eyebrow="Audit Pack Explorer · Hosted link expired"
          title="This 90-day Audit Pack link has expired."
          lead="One-off Audit Pack explorer links remain active for 90 days from purchase. Generate a fresh verified snapshot against the latest policai.org register, or move to a continuous drift-monitored workspace."
          actions={
            <Link href="/pack" className="btn">
              <span>Generate Fresh Audit Pack</span>
              <IconArrowRight size={16} />
            </Link>
          }
        />

        <article className="pack-expired-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <IconClock size={18} style={{ color: 'var(--alarm)' }} />
            <p className="page-eyebrow" style={{ color: 'var(--alarm)' }}>
              Snapshot archive record
            </p>
          </div>

          <h2 className="record-title">{product.name}</h2>

          <dl className="pack-checkout-summary">
            <div className="pack-checkout-summary-row">
              <dt>Prepared for</dt>
              <dd>{result.purchaserEmail}</dd>
            </div>
            <div className="pack-checkout-summary-row">
              <dt>Originally generated</dt>
              <dd>{formatAuditDateTime(result.createdAt)}</dd>
            </div>
            <div className="pack-checkout-summary-row">
              <dt>Hosted link expired</dt>
              <dd>{formatAuditDate(result.expiresAt)}</dd>
            </div>
          </dl>

          <p className="pack-kind-desc">
            If you saved local HTML, CSV, Markdown, or JSON copies when you purchased this pack,
            those files remain valid with their SHA-256 hashes. To generate a new pack from the
            current Australian AI register or upgrade to a persistent workspace with nightly drift
            monitoring, choose an option below.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
            <Link href="/pack" className="btn">
              <span>Build New Audit Pack</span>
              <IconArrowRight size={15} />
            </Link>
            <Link href="/login?redirectTo=%2Fworkspaces" className="btn btn-secondary">
              Open Live Workspaces
            </Link>
            <a
              href="mailto:audit@policai.org"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              className="btn btn-ghost"
            >
              Contact audit@policai.org
            </a>
          </div>
        </article>

        <div className="audit-banner" style={{ marginTop: 'var(--space-6)', display: 'flex', gap: '0.75rem' }}>
          <IconShield
            size={18}
            style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }}
          />
          <p style={{ margin: 0, fontSize: 'var(--type-small)' }}>{NON_LEGAL_ADVICE_NOTICE}</p>
        </div>
      </section>
    );
  }

  return (
    <PackExplorer
      token={token}
      document={result.document}
      packKind={result.packKind}
      purchaserEmail={result.purchaserEmail}
      createdAt={result.createdAt}
      expiresAt={result.expiresAt}
      creditPromoCode={result.creditPromoCode}
      creditExpiresAt={result.creditExpiresAt}
      serverNowMs={nowMs}
    />
  );
}
