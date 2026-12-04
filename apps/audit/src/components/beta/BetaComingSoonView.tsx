import Link from 'next/link';
import { IconArrowRight, IconLock, IconMail } from '@/components/icons';
import { BetaUnlockForm } from '@/components/beta/BetaUnlockForm';
import { PageBar } from '@/components/layout/PageBar';
import { PackVsWorkspaceMatrix } from '@/components/pricing/PackVsWorkspaceMatrix';
import {
  AuditEditorialShowcase,
  DocumentScanAnimation,
  ProvenanceDriftDiagram,
} from '@/components/visuals/AuditVisuals';
import type { SamplePreview, SamplePreviewStatus } from '@/lib/sample-preview';
import { getJurisdictionLabel, getReadinessStatusLabel } from '@/lib/taxonomy';
import './beta.css';

const STATUS_TONE: Record<SamplePreviewStatus, string> = {
  drift_review_required: 'drift',
  gap_identified: 'gap',
  evidence_recorded: 'evidence',
  not_assessed: 'unassessed',
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const FEATURE_PREVIEWS = [
  {
    tag: 'Verified register',
    title: 'Primary-sourced obligation tracker',
    copy: 'Every Australian AI obligation is quoted verbatim from its official .gov.au or court source, bound to a SHA-256 fingerprint and human-owned readiness status.',
    href: '/demo?tab=tracker',
    action: 'Preview sample tracker',
  },
  {
    tag: 'Private triage',
    title: 'In-Worker PDF & DOCX document review',
    copy: 'Check draft AI policies against verified Australian clauses using in-account Cloudflare embeddings and lexical matching — zero external LLM data transfer.',
    href: '/demo?tab=review',
    action: 'Preview document review',
  },
  {
    tag: 'Governance register',
    title: 'AI system & vendor inventory',
    copy: 'Catalogue internal AI systems, copilots, and third-party vendors, link them to applicable instruments, and track review dates and residual risk.',
    href: '/demo?tab=systems',
    action: 'Preview AI inventory',
  },
  {
    tag: 'Nightly watch',
    title: 'SHA-256 regulatory drift alerts',
    copy: 'Scheduled Sydney checks diff official sources against your pinned responses and flag only affected controls with section-level diffs and digest alerts.',
    href: null,
    action: 'Included in workspaces at launch',
  },
  {
    tag: 'Board deliverables',
    title: 'One-off audit packs & exports',
    copy: 'Generate print-ready executive board briefs alongside CSV, JSON, and Markdown exports, plus a 90-day hosted web pack explorer.',
    href: '/pack/sample',
    action: 'Inspect sample board brief',
  },
  {
    tag: 'Agent & GRC integration',
    title: 'Org-scoped MCP server & REST API',
    copy: 'Connect read-only or contributor AI agents via org-scoped Bearer keys and remote MCP while preserving human-only formal attestations.',
    href: '/llms.txt',
    action: 'Read API & MCP specification',
  },
] as const;

export function BetaComingSoonView({
  summary,
  preview,
  betaRequired = false,
  nextPath = '/',
  betaError = null,
}: {
  summary: string | null;
  preview: SamplePreview;
  betaRequired?: boolean;
  nextPath?: string;
  betaError?: string | null;
}) {
  const tiles = [
    { label: 'Evidence recorded', value: preview.evidenceRecorded, tone: 'evidence' },
    { label: 'Open gaps', value: preview.gapIdentified, tone: 'gap' },
    { label: 'Drift review', value: preview.driftReviewRequired, tone: 'drift' },
    { label: 'Not assessed', value: preview.notAssessed, tone: 'unassessed' },
  ];

  return (
    <div className="beta-coming-soon">
      <PageBar title="Private beta" count={summary ?? undefined} />

      <section className="beta-hero" aria-labelledby="beta-headline">
        <div className="beta-hero-copy">
          <span className="beta-pill">
            <span className="beta-pill-dot" aria-hidden="true" />
            Coming soon · Private beta
          </span>
          <h2 id="beta-headline" className="beta-headline">
            Turn verified Australian AI rules into audit-ready evidence.
          </h2>
          <p className="beta-lead">
            Policai Audit is currently in private beta with invited Australian legal, governance,
            and compliance teams. Explore the live interactive sample workspace and board brief
            below, or unlock full access with your invite code.
          </p>
          <div className="beta-hero-actions">
            <Link href="/demo" className="btn btn-lg">
              <span>Explore sample workspace</span>
              <IconArrowRight size={16} />
            </Link>
            <Link href="/pack/sample" className="btn btn-secondary btn-lg">
              Inspect sample board brief
            </Link>
          </div>
          <p className="beta-boundary">
            Audit-readiness and source-evidence infrastructure, never legal advice. No account
            required to preview the sample workspace or board brief.
          </p>
        </div>

        <section
          id="beta-access"
          className="beta-access-card"
          aria-labelledby="beta-access-heading"
        >
          <div className="beta-access-head">
            <div>
              <p className="beta-access-eyebrow">Invited participants</p>
              <h3 id="beta-access-heading" className="beta-access-title">
                Beta login wall
              </h3>
            </div>
            <span className="beta-access-icon" aria-hidden="true">
              <IconLock size={16} />
            </span>
          </div>

          {betaRequired ? (
            <div className="audit-banner" role="status">
              Workspaces, checkout, and sign-in are currently limited to private beta participants.
              Enter your invite code below to continue.
            </div>
          ) : (
            <p className="beta-access-lead">
              Have a private beta code? Unlock full access to sign in, configure Audit Packs, and
              manage live Australian workspaces.
            </p>
          )}

          <BetaUnlockForm nextPath={nextPath} initialError={betaError} />

          <hr className="beta-access-divider" />

          <div className="beta-request-box">
            <p>
              <strong>Want early access?</strong> We are onboarding Australian law firms,
              in-house teams, and public-sector governance leads ahead of general availability.
            </p>
            <a
              href="mailto:audit@policai.org?subject=Policai%20Audit%20Private%20Beta%20Access"
              className="beta-request-link"
            >
              <IconMail size={15} />
              <span>Request beta access via audit@policai.org</span>
            </a>
          </div>
        </section>
      </section>

      <section className="beta-section" aria-labelledby="beta-live-preview-heading">
        <div className="beta-section-head">
          <div>
            <h2 id="beta-live-preview-heading" className="beta-section-title">
              Live preview from the verified register
            </h2>
            <p className="beta-section-lead">
              Built directly on primary-sourced Australian instruments synced daily from{' '}
              <a href="https://policai.org" target="_blank" rel="noopener noreferrer">
                policai.org
              </a>
              .
            </p>
          </div>
          <Link href="/demo" className="beta-feature-link">
            Open full sample workspace →
          </Link>
        </div>

        <div className="beta-preview-band">
          <section className="sample-preview" aria-labelledby="beta-sample-preview-title">
            <div className="sample-preview-head">
              <h3 id="beta-sample-preview-title" className="sample-preview-title">
                Sample workspace snapshot
              </h3>
              <span className="sample-preview-count">
                {plural(preview.itemCount, 'tracked item', 'tracked items')},{' '}
                {plural(preview.instrumentCount, 'instrument', 'instruments')}
              </span>
            </div>
            <dl className="sample-preview-tiles">
              {tiles.map((tile) => (
                <div key={tile.label} className="sample-preview-tile">
                  <dt>{tile.label}</dt>
                  <dd className={`sample-preview-value sample-tone--${tile.tone}`}>
                    {tile.value}
                  </dd>
                </div>
              ))}
            </dl>
            <ul className="sample-preview-rows">
              {preview.rows.map((row) => (
                <li key={row.policyId} className="sample-preview-row">
                  <span className="sample-preview-row-main">
                    <span className="sample-preview-row-title">{row.title}</span>
                    <span className="sample-preview-row-meta">
                      {getJurisdictionLabel(row.jurisdiction)},{' '}
                      {plural(row.itemCount, 'tracked item', 'tracked items')}
                    </span>
                  </span>
                  <span
                    className={`sample-preview-status sample-tone--${STATUS_TONE[row.status]}`}
                  >
                    {getReadinessStatusLabel(row.status)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <div className="beta-scan-panel">
            <div className="audit-visual-head">
              <div>
                <p className="audit-visual-eyebrow">Private document triage</p>
                <h3 className="audit-visual-title">Clause-grounded PDF &amp; DOCX review</h3>
              </div>
              <span className="audit-visual-meta">Zero outbound text transfer</span>
            </div>
            <DocumentScanAnimation active />
            <div className="audit-visual-foot">
              <span>Matches draft policies to verified clauses inside Cloudflare Workers.</span>
              <Link href="/demo?tab=review">Try sample review →</Link>
            </div>
          </div>
        </div>
      </section>

      <section className="audit-visual-band" aria-label="Evidence pack and provenance workflow">
        <AuditEditorialShowcase />
        <ProvenanceDriftDiagram />
      </section>

      <section className="beta-section" aria-labelledby="beta-features-heading">
        <div className="beta-section-head">
          <div>
            <h2 id="beta-features-heading" className="beta-section-title">
              What is launching in Policai Audit
            </h2>
            <p className="beta-section-lead">
              Inspect live previews of the workspace, document triage, AI system inventory, and
              board brief before general availability.
            </p>
          </div>
        </div>

        <ul className="beta-features-grid">
          {FEATURE_PREVIEWS.map((feature) => (
            <li key={feature.title} className="beta-feature-card">
              <div className="beta-feature-top">
                <span className="beta-feature-tag">{feature.tag}</span>
                <h3 className="beta-feature-title">{feature.title}</h3>
                <p className="beta-feature-copy">{feature.copy}</p>
              </div>
              {feature.href ? (
                <Link href={feature.href} className="beta-feature-link">
                  <span>{feature.action}</span>
                  <IconArrowRight size={14} />
                </Link>
              ) : (
                <span className="beta-feature-status">{feature.action}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <div className="home-matrix-wrap">
        <PackVsWorkspaceMatrix headingId="beta-pack-vs-workspace-heading" showActions={false} />
        <p className="home-plans-note">
          Checkout and workspace provisioning open at general availability or immediately with a
          private beta access code.
        </p>
      </div>
    </div>
  );
}
