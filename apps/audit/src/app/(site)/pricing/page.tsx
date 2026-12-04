import type { Metadata } from 'next';
import Link from 'next/link';
import {
  IconArrowRight,
  IconCheck,
  IconMail,
  IconShield,
} from '@/components/icons';
import { PageIntro } from '@/components/layout/PageIntro';
import { PackVsWorkspaceMatrix } from '@/components/pricing/PackVsWorkspaceMatrix';
import { fetchAuditCatalog } from '@/lib/catalog';
import { PACK_PRODUCTS, SUBSCRIPTION_PLANS } from '@/lib/pricing';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'Transparent Australian pricing (AUD, no GST charged) for Policai Audit one-off board packs and continuous SHA-256 drift-monitored AI compliance workspaces.',
};

const COMPARISON_ROWS = [
  {
    feature: 'Pricing & procurement',
    policai: 'Transparent self-serve AUD (no GST charged) from $249 one-off or $149/mo; PO and invoice for Enterprise',
    legacy: 'Opaque custom enterprise quotes and multi-month sales cycles',
  },
  {
    feature: 'Australian regulatory truth',
    policai: '219 live-monitored .gov.au agencies, parliaments, regulators, and 31 courts/tribunals',
    legacy: 'Manual rule setup per client by implementation consultants',
  },
  {
    feature: 'Provenance & drift detection',
    policai: 'Cryptographic SHA-256 source hashes, verbatim legal pinpoints, and nightly section-level diffs',
    legacy: 'Periodic manual policy updates without primary-source hash trails',
  },
  {
    feature: 'Legal defensibility boundary',
    policai: 'Human-owned readiness states & auditor sign-off logs — zero black-box AI legal verdicts',
    legacy: 'Automated pass/fail scores that still require counsel re-verification',
  },
  {
    feature: 'Data residency',
    policai: 'Dedicated Australian Neon PostgreSQL (AWS Sydney ap-southeast-2) + Oceania R2',
    legacy: 'Often US/EU multi-tenant clouds unless paying enterprise add-ons',
  },
] as const;

const FAQ_ITEMS = [
  {
    q: 'Do prices include GST?',
    a: 'No GST is charged. Tideflow Pty Ltd is not registered for GST, so every AUD price shown is the full amount you pay. Stripe Checkout can record your organisation ABN and issues a PDF invoice and receipt, which is not a tax invoice. Enterprise and government teams can also pay by 30-day purchase order and invoice.',
  },
  {
    q: 'How does the 30-day 100% Audit Pack credit work?',
    a: 'When you purchase a Court Pack ($249) or Organisation Pack ($495), our Stripe webhook automatically issues a single-use promotion code for 100% of the pack fee valid for 30 days toward any Practitioner or Team workspace subscription.',
  },
  {
    q: 'Does Policai Audit replace qualified Australian legal advice?',
    a: 'No. Policai Audit is primary-source evidence and record-keeping infrastructure. It never outputs automated legal compliance verdicts — every obligation is bound to its verbatim official source quote and SHA-256 hash so your legal, risk, and audit teams own the determination.',
  },
  {
    q: 'Where is our workspace data stored?',
    a: 'All workspace assessments, evidence notes, control owners, and attestation trails are stored in a dedicated Neon PostgreSQL database in AWS Sydney (ap-southeast-2), strictly isolated per organisation with role-based access control.',
  },
  {
    q: 'Can we start with a one-off pack or free workspace before upgrading?',
    a: 'Yes. You can inspect the Sample workspace without signing in, download a Sample Board Brief for free, sign in to the Free workspace tier (1 active assessment), or order a one-off Audit Pack with zero ongoing commitment.',
  },
] as const;

const ENTERPRISE_MAILTO =
  'mailto:audit@policai.org?subject=Policai%20Audit%20Enterprise%20%2F%20AUD%20Invoice%20PO%20Enquiry&body=Organisation%20name%3A%0AABN%3A%0AEstimated%20seats%20%2F%20tier%20(Team%20%2F%20Enterprise)%3A%0APreferred%20billing%20(Annual%20PO%20%2F%20AUD%20invoice%20no%20GST%20charged%20%2F%20Card)%3A%0AKey%20jurisdictions%20or%20AI%20systems%20in%20scope%3A';

export default async function PricingPage() {
  let catalog = null;
  try {
    catalog = await fetchAuditCatalog();
  } catch {
    catalog = null;
  }

  const instrumentCount = catalog?.policies.length ?? 100;
  const obligationCount = catalog?.obligations.length ?? 500;
  const courtCount =
    catalog?.policies.filter((p) => p.type === 'practice_note').length ?? 31;

  return (
    <div className="pricing-page">
      <PageIntro
        eyebrow="Transparent Australian pricing · AUD, no GST charged"
        title="Start with a pinned Audit Pack or run continuous SHA-256 workspaces"
        lead={`Built on ${instrumentCount}+ verified Australian instruments, ${obligationCount}+ structured obligations, and ${courtCount} courts and tribunals. Self-serve Stripe Checkout for individuals and teams, or 30-day invoice / PO billing for government and enterprise.`}
        actions={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <Link href="/pack/sample" className="btn btn-secondary">
              Inspect Sample Board Brief
            </Link>
            <Link href="/demo" className="btn">
              <span>Open sample workspace</span>
              <IconArrowRight size={16} />
            </Link>
          </div>
        }
      />

      <section className="landing-section" aria-labelledby="pricing-packs-heading">
        <div className="landing-section-head">
          <div>
            <p className="page-eyebrow">One-off deliverables · No subscription required</p>
            <h2 id="pricing-packs-heading" className="page-title">
              SHA-256 Pinned Audit Packs
            </h2>
          </div>
          <p className="label">100% creditable toward a subscription within 30 days</p>
        </div>

        <div className="pricing-pack-grid">
          <article className="offering-card">
            <div>
              <p className="page-eyebrow">Litigation &amp; chambers</p>
              <h3 className="record-title">{PACK_PRODUCTS.court_pack.name}</h3>
              <p className="audit-price">$249 <span className="pricing-unit">one-off · no GST charged</span></p>
              <p className="field-hint">{PACK_PRODUCTS.court_pack.description}</p>
              <ul className="offering-features">
                <li>
                  <IconCheck size={15} />
                  <span>All {courtCount} Australian courts and tribunals in one register</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Verbatim judicial directions, disclosure rules, and affidavit prohibitions</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>90-day hosted Web Explorer + print-ready PDF, CSV, JSON, Markdown</span>
                </li>
              </ul>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <Link href="/pack?pack=court" className="btn">
                <span>Configure Court Pack</span>
                <IconArrowRight size={16} />
              </Link>
              <Link href="/pack/sample" className="btn btn-ghost">
                Sample PDF
              </Link>
            </div>
          </article>

          <article className="offering-card offering-card--featured">
            <div>
              <p className="page-eyebrow">In-house legal, risk &amp; procurement</p>
              <h3 className="record-title">{PACK_PRODUCTS.organisation_pack.name}</h3>
              <p className="audit-price">$495 <span className="pricing-unit">one-off · no GST charged</span></p>
              <p className="field-hint">{PACK_PRODUCTS.organisation_pack.description}</p>
              <ul className="offering-features">
                <li>
                  <IconCheck size={15} />
                  <span>Tailored Federal, state/territory, and sector obligation scope</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Legal force classification, verbatim scope quotes, and SHA-256 hashes</span>
                </li>
                <li>
                  <IconCheck size={15} />
                  <span>Instant fulfillment + 100% 30-day credit promo code toward SaaS plans</span>
                </li>
              </ul>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <Link href="/pack" className="btn">
                <span>Configure Organisation Pack</span>
                <IconArrowRight size={16} />
              </Link>
              <Link href="/pack/sample" className="btn btn-ghost">
                Sample PDF
              </Link>
            </div>
          </article>
        </div>
      </section>

      <section className="landing-section" aria-labelledby="pricing-plans-heading">
        <div className="landing-section-head">
          <div>
            <p className="page-eyebrow">Continuous audit readiness · AWS Sydney residency</p>
            <h2 id="pricing-plans-heading" className="page-title">
              Recurring Workspace Subscriptions
            </h2>
          </div>
          <p className="label">Practitioner and Team annual plans include 2 months free</p>
        </div>

        <div className="pricing-tier-grid">
          <article className="offering-card">
            <div>
              <p className="page-eyebrow">Evaluate live</p>
              <h3 className="record-title">{SUBSCRIPTION_PLANS.free.name}</h3>
              <p className="audit-price">$0 <span className="pricing-unit">/ month</span></p>
              <p className="field-hint">
                Test your own organisation scope in a private Australian workspace before upgrading.
              </p>
              <ul className="offering-features">
                <li><IconCheck size={15} /><span>1 seat · 1 active scoped assessment</span></li>
                <li><IconCheck size={15} /><span>Live SHA-256 obligation pinning &amp; evidence notes</span></li>
                <li><IconCheck size={15} /><span>Markdown, JSON, CSV &amp; print brief exports</span></li>
              </ul>
            </div>
            <Link href="/login" className="btn btn-secondary">
              <span>Start Free Workspace</span>
              <IconArrowRight size={15} />
            </Link>
          </article>

          <article className="offering-card">
            <div>
              <p className="page-eyebrow">Solo counsel &amp; consultants</p>
              <h3 className="record-title">{SUBSCRIPTION_PLANS.practitioner.name}</h3>
              <p className="audit-price">
                $149 <span className="pricing-unit">/ mo · or $1,490/yr</span>
              </p>
              <p className="field-hint">
                Continuous regulatory drift monitoring for solo practitioners, DPOs, and AI advisers.
              </p>
              <ul className="offering-features">
                <li><IconCheck size={15} /><span>1 seat · up to 5 active assessments</span></li>
                <li><IconCheck size={15} /><span>Private Semantic PDF/DOCX Document Review &amp; Org Custom Rules</span></li>
                <li><IconCheck size={15} /><span>AI System &amp; Vendor Inventory with APP 1.7 ADM tracking</span></li>
                <li><IconCheck size={15} /><span>Nightly SHA-256 Clause Drift Diffs + Email &amp; Slack/Teams digests</span></li>
              </ul>
            </div>
            <div className="pricing-card-actions">
              <Link
                href="/login?redirectTo=%2Fworkspaces%3Fplan%3Dpractitioner%26interval%3Dmonth"
                className="btn btn-secondary"
              >
                <span>Practitioner Monthly ($149/mo)</span>
                <IconArrowRight size={15} />
              </Link>
              <Link
                href="/login?redirectTo=%2Fworkspaces%3Fplan%3Dpractitioner%26interval%3Dyear"
                className="btn btn-ghost btn-sm"
              >
                <span>Or Annual $1,490/yr (2 months free)</span>
              </Link>
            </div>
          </article>

          <article className="offering-card offering-card--featured">
            <div>
              <p className="page-eyebrow">Most popular · Law firms &amp; risk teams</p>
              <h3 className="record-title">{SUBSCRIPTION_PLANS.team.name}</h3>
              <p className="audit-price">
                $449 <span className="pricing-unit">/ mo · or $4,490/yr</span>
              </p>
              <p className="field-hint">
                Collaborative AI governance across multiple matters, business units, and AI systems.
              </p>
              <ul className="offering-features">
                <li><IconCheck size={15} /><span>10 seats · up to 25 active assessments · Team RBAC</span></li>
                <li><IconCheck size={15} /><span>Private Semantic PDF/DOCX Document Review &amp; Org Custom Rules</span></li>
                <li><IconCheck size={15} /><span>AI System &amp; Vendor Inventory + auditor-gated attestation trails</span></li>
                <li><IconCheck size={15} /><span>Nightly SHA-256 Clause Drift Diffs + Slack/Teams digests</span></li>
              </ul>
            </div>
            <div className="pricing-card-actions">
              <Link
                href="/login?redirectTo=%2Fworkspaces%3Fplan%3Dteam%26interval%3Dmonth"
                className="btn"
              >
                <span>Team Monthly ($449/mo)</span>
                <IconArrowRight size={15} />
              </Link>
              <Link
                href="/login?redirectTo=%2Fworkspaces%3Fplan%3Dteam%26interval%3Dyear"
                className="btn btn-ghost btn-sm"
              >
                <span>Or Annual $4,490/yr (2 months free)</span>
              </Link>
            </div>
          </article>

          <article className="offering-card">
            <div>
              <p className="page-eyebrow">Government &amp; regulated enterprise</p>
              <h3 className="record-title">{SUBSCRIPTION_PLANS.enterprise.name}</h3>
              <p className="audit-price">
                $15,000 <span className="pricing-unit">/ yr ($1,250/mo equivalent, annual PO and invoice)</span>
              </p>
              <p className="field-hint">
                Whole-of-organisation AI compliance readiness with AUD invoice / PO (no GST charged) and onboarding.
              </p>
              <ul className="offering-features">
                <li><IconCheck size={15} /><span>100 seats · unlimited active assessments</span></li>
                <li><IconCheck size={15} /><span>30-day invoice / purchase order billing</span></li>
                <li><IconCheck size={15} /><span>Dedicated onboarding &amp; custom scope configuration</span></li>
                <li><IconCheck size={15} /><span>Sydney PostgreSQL residency &amp; security questionnaire pack</span></li>
              </ul>
            </div>
            <a href={ENTERPRISE_MAILTO} className="btn btn-secondary">
              <IconMail size={15} />
              <span>Request invoice / PO</span>
            </a>
          </article>
        </div>
      </section>

      <PackVsWorkspaceMatrix headingId="pricing-pack-vs-workspace-heading" showActions={false} />

      <section className="pricing-enterprise-card" aria-labelledby="enterprise-po-heading">
        <div>
          <p className="page-eyebrow">Australian Government, Law Firms &amp; Enterprise Procurement</p>
          <h2 id="enterprise-po-heading" className="record-title">
            Need a formal quote, an invoice showing our ABN, or a vendor security pack?
          </h2>
          <p className="field-hint" style={{ marginTop: '0.4rem' }}>
            We issue 30-day AUD invoices (no GST charged) for Annual Team ($4,490/yr) and Enterprise
            ($15,000/yr) workspaces, and can provision your organisation workspace before payment
            clears.
          </p>
        </div>
        <a href={ENTERPRISE_MAILTO} className="btn">
          <IconMail size={16} />
          <span>Email audit@policai.org</span>
        </a>
      </section>

      <section className="landing-section" aria-labelledby="comparison-heading">
        <div className="landing-section-head">
          <div>
            <p className="page-eyebrow">Why Policai Audit</p>
            <h2 id="comparison-heading" className="page-title">
              Primary-source Australian truth without enterprise sales friction
            </h2>
          </div>
        </div>
        <div className="sample-table-wrap">
          <table className="sample-table">
            <thead>
              <tr>
                <th>Capability</th>
                <th>Policai Audit</th>
                <th>Legacy enterprise-only suites</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature}>
                  <td><strong>{row.feature}</strong></td>
                  <td>{row.policai}</td>
                  <td className="field-hint">{row.legacy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="landing-section" aria-labelledby="faq-heading">
        <div className="landing-section-head">
          <div>
            <p className="page-eyebrow">Frequently asked questions</p>
            <h2 id="faq-heading" className="page-title">
              Billing, GST, data residency, and legal boundary
            </h2>
          </div>
        </div>
        <div className="pricing-faq-grid">
          {FAQ_ITEMS.map((item) => (
            <article key={item.q} className="pricing-faq-item">
              <h3 className="section-title">{item.q}</h3>
              <p className="field-hint">{item.a}</p>
            </article>
          ))}
        </div>
        <div className="audit-banner" style={{ marginTop: '1.5rem', display: 'flex', gap: '0.75rem' }}>
          <IconShield size={18} style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }} />
          <div>
            <strong>General information and record-keeping infrastructure.</strong> Policai Audit
            does not provide legal advice. Always review primary official instruments and obtain
            qualified Australian legal counsel for binding compliance determinations.
          </div>
        </div>
      </section>
    </div>
  );
}
