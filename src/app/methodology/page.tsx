import type { Metadata } from 'next';
import Link from 'next/link';
import {
  getCollectionMeta,
  getPolicies,
  getSourceMonitoring,
} from '@/lib/data-service';
import { WATCH_SOURCES } from '@/lib/pipeline/sources';
import { summarizeManualSourceCoverage } from '@/lib/source-monitoring';
import { MetricStrip, PageIntro } from '@/components/layout';
import { ProvenancePipelineSvg } from '@/components/methodology/ProvenancePipelineSvg';
import { A2J_URL, AUDIT_URL } from '@/lib/site-nav';
import { pageAlternates, pageSocialMeta } from '@/lib/site-seo';

export const revalidate = 3600;

const METHODOLOGY_TITLE = 'Methodology and verification';
const METHODOLOGY_DESCRIPTION =
  'How Policai discovers, verifies, reviews and publishes Australian AI policy records, and which machine feeds and APIs are available.';

export const metadata: Metadata = {
  title: METHODOLOGY_TITLE,
  description: METHODOLOGY_DESCRIPTION,
  alternates: pageAlternates('/methodology'),
  ...pageSocialMeta({
    title: METHODOLOGY_TITLE,
    description: METHODOLOGY_DESCRIPTION,
    path: '/methodology',
  }),
};

export default async function MethodologyPage() {
  const [publicPolicies, editorialPolicies, meta, monitoring] =
    await Promise.all([
      getPolicies(),
      getPolicies(undefined, { access: 'admin' }),
      getCollectionMeta(),
      getSourceMonitoring(),
    ]);
  const manualCoverage = summarizeManualSourceCoverage(
    WATCH_SOURCES,
    monitoring,
  );
  const editorialRegisterCount = editorialPolicies.filter(
    (policy) => policy.status !== 'trashed',
  ).length;
  const withheldCount = Math.max(
    0,
    editorialRegisterCount - publicPolicies.length,
  );

  return (
    <article>
      <PageIntro
        title="Methodology and verification"
        meta={<MetricStrip metrics={[
          { value: publicPolicies.length, label: 'public records' },
          { value: withheldCount, label: 'withheld for review' },
          { value: meta.collector.automaticSourceCount, label: 'automatic sources' },
          { value: manualCoverage.total, label: 'manual sources' },
        ]} />}
        description="How records are discovered, verified and published."
      />

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="max-w-[72ch] space-y-8 px-4 py-6 text-sm leading-6 sm:px-6 lg:px-10 lg:py-8">
        <section className="space-y-2">
          <h2 id="trust-levels" tabIndex={-1} className="scroll-mt-20 text-[0.9375rem] font-semibold tracking-[-0.01em]">Trust levels</h2>
          <dl className="space-y-2">
            <div className="rounded-md border border-border bg-card px-4 py-3">
              <dt className="flex items-center gap-2 font-medium">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[var(--trust)]" />
                Verified register record
              </dt>
              <dd className="text-muted-foreground">
                Title, jurisdiction, issuer, type, status, displayed date, and
                summary checked against an official primary source by an
                editor.
              </dd>
            </div>
            <div className="rounded-md border border-border bg-card px-4 py-3">
              <dt className="flex items-center gap-2 font-medium">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border-2 border-dashed border-[var(--caution)]" />
                Automated radar item
              </dt>
              <dd className="text-muted-foreground">
                A lead detected on an official source. Keyword rules decide
                whether it is about AI policy. Until late December 2026 a
                language model running on our own server did this too. No page
                text is sent to an outside AI service.
                Machine confidence is capped at 0.65 in every stored and
                displayed figure, so a radar item never reads
                as more certain than an editor&apos;s review, and it remains
                “Needs review” until editorially checked against the primary
                source.
              </dd>
            </div>
          </dl>
          <ProvenancePipelineSvg
            sourceCount={meta.collector.automaticSourceCount + manualCoverage.total}
            recordCount={publicPolicies.length}
          />
        </section>

        <section className="space-y-2 border-t border-border pt-6">
          <h2 id="source-and-date-rules" tabIndex={-1} className="scroll-mt-20 text-[0.9375rem] font-semibold tracking-[-0.01em]">Source and date rules</h2>
          <ul className="list-disc pl-5 text-muted-foreground space-y-2">
            <li>
              Verified records use the official instrument page or document.
            </li>
            <li>
              News pages, feeds, and sitemaps are discovery sources, not final
              authority.
            </li>
            <li>
              Discovery time is never substituted for an unknown publication
              or effective date.
            </li>
            <li>
              Machine confidence is relevance evidence, not a verification
              score.
            </li>
          </ul>
        </section>

        <section className="space-y-2 border-t border-border pt-6">
          <h2 id="register-state" tabIndex={-1} className="scroll-mt-20 text-[0.9375rem] font-semibold tracking-[-0.01em]">Current register state</h2>
          <p className="text-muted-foreground">
            {publicPolicies.length} records are currently publishable in the
            public register.
            {withheldCount > 0
              ? ` ${withheldCount} additional editorial records are withheld because they are awaiting review or have changed at source. Records past their 90-day review interval stay published and are labelled “Review due”.`
              : ' No non-trashed editorial records are currently withheld.'}
          </p>
        </section>

        <section className="space-y-2 border-t border-border pt-6">
          <h2 id="collection-health" tabIndex={-1} className="scroll-mt-20 text-[0.9375rem] font-semibold tracking-[-0.01em]">Collection health</h2>
          <p className="text-muted-foreground">
            The latest run is <strong>{meta.collector.health}</strong>, with{' '}
            {meta.collector.successfulSourceCount} of{' '}
            {meta.collector.dueSourceCount} due sources successfully checked.
            A run with poor coverage is failed even when the automation process
            itself completed.
          </p>
          <p className="mt-2 text-muted-foreground">
            Per-source detail, including sources whose last completed check is
            overdue, is on the{' '}
            <Link href="/status" className="text-primary underline underline-offset-4 hover:no-underline">
              source status page
            </Link>
            .
          </p>
          <p className="mt-2 text-muted-foreground">
            The catalogue contains {meta.collector.automaticSourceCount}{' '}
            automatic sources and {manualCoverage.total} sources requiring an
            explicit browser-based review because their publishers block
            reliable automation. {manualCoverage.current} of those manual
            sources have been successfully checked within their review cadence
            {manualCoverage.unavailable > 0
              ? `; ${manualCoverage.unavailable} are currently recorded as unavailable.`
              : '.'}
          </p>
        </section>

        <section className="space-y-2 border-t border-border pt-6">
          <h2 id="machine-feeds" tabIndex={-1} className="scroll-mt-20 text-[0.9375rem] font-semibold tracking-[-0.01em]">
            Machine feeds and API
          </h2>
          <p className="text-muted-foreground">
            Read-only surfaces for feed readers and agents. They use the same
            public projection as the site: verified, non-trashed, non-withheld
            register records, and non-dismissed developments. Response shapes
            stay as they are unless a concrete consumer needs a change.
          </p>
          <h3 className="mt-5 font-medium">Feeds</h3>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-muted-foreground">
            <li>
              <a
                href="/feed.xml"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /feed.xml
              </a>
              : Atom feed of recent public developments (the same list as{' '}
              <Link
                href="/developments"
                className="text-primary underline underline-offset-4 hover:no-underline"
              >
                /developments
              </Link>
              ). There is no separate developments-only Atom path; this is that
              feed.
            </li>
            <li>
              <a
                href="/analysis/feed.xml"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /analysis/feed.xml
              </a>
              : Atom feed of published analysis pieces.
            </li>
            <li>
              Scoped feeds: <span className="text-xs">/feeds/jurisdiction/&#123;id&#125;/feed.xml</span> (and{' '}
              <span className="text-xs">feed.json</span>) for developments by jurisdiction, and{' '}
              <span className="text-xs">/feeds/theme/&#123;theme&#125;/feed.xml</span> (and{' '}
              <span className="text-xs">feed.json</span>) for register records by theme.
            </li>
          </ul>
          <h3 className="mt-5 font-medium">JSON, clause exports and markdown</h3>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-muted-foreground">
            <li>
              <a
                href="/api/policies"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/policies
              </a>
              : search the public register;{' '}
              <span className="text-xs">/api/policies/&#123;id&#125;</span>{' '}
              returns one record.
            </li>
            <li>
              <span className="text-xs">
                /api/policies/&#123;id&#125;/markdown
              </span>
              : one public record as{' '}
              <span className="text-xs">text/markdown</span> with
              source URL, verification and review stamps. Linked from each
              policy page.
            </li>
            <li>
              <a
                href="/api/search/clauses"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/search/clauses
              </a>
              : hybrid semantic and pinpoint lexical clause search across verified
              instruments (filter by jurisdiction, type, legal force, clause kind,
              or policy IDs).
            </li>
            <li>
              <span className="text-xs">
                /api/policies/&#123;id&#125;/chunks
              </span>
              : licence-tiered semantic clauses for one record (
              <span className="text-xs">?format=json|jsonl|md</span>);{' '}
              <a
                href="/api/chunks/manifest"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/chunks/manifest
              </a>{' '}
              indexes the public chunk outlines.
            </li>
            <li>
              <a
                href="/api/rule-finder"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/rule-finder
              </a>
              : reviewed register rules grouped by legal force for audience and
              jurisdiction profiles.
            </li>
            <li>
              <a
                href="/api/court-requirements"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/court-requirements
              </a>
              : reviewer-verified Australian court and tribunal AI requirements
              with verbatim quotes and source hashes.
            </li>
            <li>
              <a
                href="/api/legislation"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/legislation
              </a>
              : tracked bills, Acts and legislative instruments with lifecycle
              stages and sourced parliamentary events.
            </li>
            <li>
              <a
                href="/api/analysis"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/analysis
              </a>
              : metadata for published analysis pieces (filter by type, cited
              policy, or search text).
            </li>
            <li>
              <a
                href="/api/developments"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/developments
              </a>
              : search public developments (JSON; filters for jurisdiction,
              status, since, and limit).
            </li>
            <li>
              <a
                href="/api/status"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/status
              </a>
              : collection health and freshness; the human page is{' '}
              <Link
                href="/status"
                className="text-primary underline underline-offset-4 hover:no-underline"
              >
                /status
              </Link>
              .
            </li>
            <li>
              Also public and read-only:{' '}
              <a
                href="/api/timeline"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/timeline
              </a>
              ,{' '}
              <a
                href="/api/agencies"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/agencies
              </a>
              ,{' '}
              <a
                href="/api/network"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /api/network
              </a>
              , and static projections including{' '}
              <a
                href="/data/audit-catalog.json"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /data/audit-catalog.json
              </a>
              .
            </li>
          </ul>
          <h3 className="mt-5 font-medium">Agent discovery, WebMCP and suite surfaces</h3>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-muted-foreground">
            <li>
              <a
                href="/llms.txt"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                /llms.txt
              </a>
              : machine-readable index of public Policai APIs, chunk exports, and
              companion suite endpoints.
            </li>
            <li>
              Browser WebMCP: 6 read-only tools registered when{' '}
              <span className="text-xs">document.modelContext</span> is present (
              <span className="text-xs">search_policies</span>,{' '}
              <span className="text-xs">get_policy</span>,{' '}
              <span className="text-xs">search_court_requirements</span>,{' '}
              <span className="text-xs">list_developments</span>,{' '}
              <span className="text-xs">find_rules</span>, and{' '}
              <span className="text-xs">search_clauses</span>).
            </li>
            <li>
              Policai A2J:{' '}
              <a
                href={`${A2J_URL}/mcp`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-primary underline underline-offset-4 hover:no-underline"
              >
                a2j.policai.org/mcp
              </a>{' '}
              exposes the public access-to-justice MCP server alongside{' '}
              <a
                href={A2J_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-4 hover:no-underline"
              >
                Policai A2J
              </a>
              .
            </li>
            <li>
              Policai Audit:{' '}
              <a
                href={AUDIT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-4 hover:no-underline"
              >
                audit.policai.org
              </a>{' '}
              consumes the public register snapshot to generate frozen,
              SHA-256-provenanced audit packs and private compliance workspaces.
            </li>
          </ul>
          <p className="mt-4 text-muted-foreground">
            Endpoint filters and response forms are described in the repository
            file{' '}
            <a
              href="https://github.com/l0cka/policai/blob/main/docs/api.md"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-4 hover:no-underline"
            >
              docs/api.md
            </a>
            .
          </p>
        </section>

        <section className="space-y-2 border-t border-border pt-6">
          <h2 id="open-data" tabIndex={-1} className="scroll-mt-20 text-[0.9375rem] font-semibold tracking-[-0.01em]">Open data and corrections</h2>
          <p className="text-muted-foreground">
            Canonical records are versioned in Git and available as{' '}
            <a
              href="/data/policies.json"
              className="text-primary underline underline-offset-4 hover:no-underline"
            >
              open JSON
            </a>
            . Feeds and the JSON API are listed under{' '}
            <a
              href="#machine-feeds"
              className="text-primary underline underline-offset-4 hover:no-underline"
            >
              Machine feeds and API
            </a>
            . Corrections can be proposed through{' '}
            <a
              href="https://github.com/l0cka/policai"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-4 hover:no-underline"
            >
              GitHub
            </a>
            . Return to the{' '}
            <Link href="/" className="text-primary underline underline-offset-4 hover:no-underline">
              policy register
            </Link>
            .
          </p>
        </section>
      </div>
        <nav aria-label="On this page" className="hidden border-l border-border px-5 py-8 text-[0.8125rem] lg:block">
          <div className="sticky top-6">
          <p className="text-xs font-medium text-muted-foreground">On this page</p>
          <ul className="mt-2">
            <li><a href="#trust-levels" className="flex min-h-8 items-center rounded-md px-2 -mx-2 text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground">Trust levels</a></li>
            <li><a href="#source-and-date-rules" className="flex min-h-8 items-center rounded-md px-2 -mx-2 text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground">Source and date rules</a></li>
            <li><a href="#register-state" className="flex min-h-8 items-center rounded-md px-2 -mx-2 text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground">Current register state</a></li>
            <li><a href="#collection-health" className="flex min-h-8 items-center rounded-md px-2 -mx-2 text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground">Collection health</a></li>
            <li><a href="#machine-feeds" className="flex min-h-8 items-center rounded-md px-2 -mx-2 text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground">Machine feeds and API</a></li>
            <li><a href="#open-data" className="flex min-h-8 items-center rounded-md px-2 -mx-2 text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground">Open data and corrections</a></li>
          </ul>
          </div>
        </nav>
      </div>
    </article>
  );
}
