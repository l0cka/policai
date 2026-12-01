import { fetchAuditCatalog, parseScopeParams, selectPackScope } from '@/lib/catalog';
import { withDbTransaction } from '@/lib/db';
import { fulfillPaidCheckoutSession } from '@/lib/pack-fulfillment';
import { PACK_PRODUCTS } from '@/lib/pricing';
import { resolvePackTokenSecret, retrieveCheckoutSession } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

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

    try {
      const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
      if (!secretKey) {
        throw new Error('Stripe is not configured on this environment.');
      }
      const session = await retrieveCheckoutSession(sessionId, secretKey);
      if (session.mode !== 'payment' || session.paymentStatus !== 'paid') {
        throw new Error('Payment has not completed yet. Refresh in a moment to claim your pack.');
      }
      const catalog = await fetchAuditCatalog();
      const tokenSecret = resolvePackTokenSecret();
      const fulfilled = await withDbTransaction((dbQuery) =>
        fulfillPaidCheckoutSession({
          query: dbQuery,
          session: {
            sessionId: session.id,
            purchaserEmail: session.customerEmail || 'buyer@policai.org',
            metadata: session.metadata,
          },
          catalog,
          tokenSecret,
        }),
      );
      downloadToken = fulfilled.token;
      if (!downloadToken) {
        claimError =
          'This Audit Pack was already issued under an earlier download link. Use the link in your receipt email or contact audit@policai.org.';
      }
    } catch (error) {
      claimError = error instanceof Error ? error.message : 'Unable to claim your Audit Pack.';
    }

    return (
      <section>
        <p className="audit-eyebrow">Audit Pack · Purchase confirmed</p>
        <h1 className="audit-title">Your Policai Audit Pack is ready.</h1>
        {downloadToken ? (
          <article className="audit-card" style={{ marginTop: '1.5rem' }}>
            <p style={{ margin: 0 }}>
              Download your timestamped, SHA-256-provenanced pack in any format below (active for 90
              days). Bookmark or save your copies now.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <a href={`/api/packs/${downloadToken}?format=html`} className="audit-btn">
                Open Print-Ready HTML / PDF
              </a>
              <a
                href={`/api/packs/${downloadToken}?format=csv`}
                className="audit-btn audit-btn-secondary"
              >
                Download CSV
              </a>
              <a
                href={`/api/packs/${downloadToken}?format=md`}
                className="audit-btn audit-btn-secondary"
              >
                Download Markdown
              </a>
              <a
                href={`/api/packs/${downloadToken}?format=json`}
                className="audit-btn audit-btn-secondary"
              >
                Download JSON
              </a>
            </div>
          </article>
        ) : (
          <article className="audit-card" style={{ marginTop: '1.5rem' }}>
            <p style={{ margin: 0 }}>{claimError}</p>
          </article>
        )}
      </section>
    );
  }

  const scope = parseScopeParams(query);
  const product = PACK_PRODUCTS[scope.packKind];

  let catalogError: string | null = null;
  let policyCount = 0;
  let obligationCount = 0;
  let catalogVersion = '';
  let sampleTitles: string[] = [];

  try {
    const catalog = await fetchAuditCatalog();
    const selected = selectPackScope(catalog, scope);
    policyCount = selected.policies.length;
    obligationCount = selected.obligations.length;
    catalogVersion = catalog.catalogVersion;
    sampleTitles = selected.policies.slice(0, 6).map((policy) => policy.title);
  } catch (error) {
    catalogError = error instanceof Error ? error.message : 'Unable to load Policai catalog';
  }

  return (
    <section>
      <p className="audit-eyebrow">Audit Pack Preview · {product.displayPrice}</p>
      <h1 className="audit-title">{product.name}</h1>
      <p style={{ maxWidth: '68ch' }}>{product.description}</p>

      <div className="audit-grid">
        <article className="audit-card">
          <div>
            <p className="audit-eyebrow">Scope summary</p>
            {catalogError ? (
              <p style={{ fontSize: '0.9rem' }}>
                Live catalog preview unavailable right now ({catalogError}). Your pack will be
                generated against the latest verified snapshot on policai.org at checkout.
              </p>
            ) : (
              <>
                <p className="audit-price">
                  {policyCount} instruments · {obligationCount} structured obligations
                </p>
                <p style={{ fontSize: '0.82rem' }}>
                  Pinned catalog SHA-256: <code>{catalogVersion.slice(0, 16)}…</code>
                </p>
                {sampleTitles.length > 0 ? (
                  <ul style={{ paddingLeft: '1.1rem', fontSize: '0.88rem' }}>
                    {sampleTitles.map((title) => (
                      <li key={title}>{title}</li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </div>
          <p style={{ fontSize: '0.82rem', margin: 0 }}>
            Includes print-ready HTML/PDF, structured CSV, machine-readable JSON, and Markdown.
          </p>
        </article>

        <article className="audit-card">
          <div>
            <p className="audit-eyebrow">Purchase via Stripe Checkout</p>
            <p className="audit-price">{product.displayPrice}</p>
            <p style={{ fontSize: '0.88rem' }}>
              GST invoice and ABN capture via Stripe Tax. 100% of your pack fee can be credited
              toward a Practitioner or Team subscription within 30 days.
            </p>
          </div>
          <form action="/api/checkout/pack" method="POST" style={{ display: 'grid', gap: '0.75rem' }}>
            <input type="hidden" name="packKind" value={scope.packKind} />
            <input type="hidden" name="who" value={scope.audiences.join(',')} />
            <input type="hidden" name="j" value={scope.jurisdictions.join(',')} />
            <input type="hidden" name="policies" value={scope.policyIds.join(',')} />
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.85rem' }}>
              <span>Work email (for receipt and download link)</span>
              <input
                type="email"
                name="email"
                required
                placeholder="name@organisation.com.au"
                style={{
                  minHeight: '44px',
                  padding: '0 0.75rem',
                  border: '1px solid var(--rule)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                }}
              />
            </label>
            <button type="submit" className="audit-btn">
              Continue to Stripe Checkout →
            </button>
          </form>
        </article>
      </div>
    </section>
  );
}
