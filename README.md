<p align="center">
  <a href="https://policai.org">
    <img src="./docs/design/policai-readme-banner.svg" alt="Policai, Australian AI policy register" width="100%" />
  </a>
</p>

# Policai

[![Website](https://img.shields.io/badge/website-policai.org-245847?style=flat-square)](https://policai.org)
[![Pull Request Checks](https://github.com/l0cka/policai/actions/workflows/pull-request-checks.yml/badge.svg)](https://github.com/l0cka/policai/actions/workflows/pull-request-checks.yml)
[![License: AGPL-3.0](https://img.shields.io/github/license/l0cka/policai?style=flat-square)](./LICENSE)
[![Node.js >= 22.13.0](https://img.shields.io/badge/Node.js-%E2%89%A522.13.0-245847?style=flat-square&logo=nodedotjs&logoColor=white)](./package.json)

Policai is the Australian AI policy register: a curated register of federal and state/territory AI policy, regulation, governance and court guidance, where every record links to its official source. New developments are detected from official government sources every day, and only editor-reviewed records enter the register.

Product surface:

- searchable policy register with status lifecycle (active, superseded, closed, …)
- weekly view of verified developments and upcoming deadlines
- developments feed of newly detected policy activity, with provenance and confidence labels
- court AI guidance view
- timeline visualisation and a coverage map of themes by jurisdiction
- methodology and source-status pages covering verification and collection health

`/agencies` is a temporary redirect to the APS AI tracker at
[apsaitracker.app](https://apsaitracker.app/), with its owner's permission. `/map`,
`/framework` and `/blog` are retired and return 404.

## How it stays current

**Git is the database.** The canonical data lives in this repository:

- `data/policies.json` — the curated policy register (only changed by reviewed commits; served through a filtered route)
- `data/developments.json` — the automated radar feed, combined at read time
  with verified legacy announcements from the editorial chronology
- `public/data/meta.json` — public collection health metadata
- `data/dta-ai-policy-framework.json` — editorial visualization artifact gated by its related policy
- `data/timeline.json`, `agencies.json`, `commonwealth-agencies.json` —
  editorial datasets whose public JSON routes apply verification filters
- `data/watch-state.json` — retryable candidate and source-snapshot state
- `data/source-reviews.json` — detections staged for curated review
- `data/source-monitoring.json` — the manual-source review ledger

The maintainer's server runs the collector daily, from its own checkout, over the official sources that reliably permit machine retrieval. Sources protected by browser challenges are kept in the same source catalogue but reviewed through the manual coverage ledger. Candidate pages from browser-only sources are retrieved through a self-hosted Firecrawl instance, falling back to headless Chromium when Firecrawl is unavailable. New items are classified by keyword rules by default, or by the local `clef-flash` model on the collector host when `USE_CLEF_CLASSIFIER=1`, falling back to keyword rules when the model is unavailable. Either classifier path caps stored confidence at 0.65, so an automated discovery never reads as more certain than an editor's review. Change detections on already-tracked records are different: they store a relevance score of 1 because the score there records certainty that a known instrument's page changed, not classifier confidence — those detections are still editor-gated before anything publishes. Detections are validated and committed. The build bundles the data into the site, so a data commit is public once its deploy finishes. There is no runtime database.

High-confidence detections are staged in `data/source-reviews.json`; a reviewer uses the local stage → approve → publish workflow before they enter the register. The public policy timeline exposes only verified lifecycle events linked to visible register records. Verified announcements and milestones belong in Developments; legacy examples still stored in `data/timeline.json` are projected there without duplicating their evidence. The collector never writes to `policies.json` directly, and CI enforces that.

## Stack

- Next.js 16 App Router, React 19, TypeScript 5 (strict)
- Tailwind CSS 4, shadcn/ui on Radix UI
- Cheerio for scraping; keyword rules or the local Clef model for relevance classification
- Vitest; daily scheduled collection on the maintainer's server; site served from Cloudflare Workers

## Quick Start

Prerequisites: Node.js `>=22.13.0`, npm. CI uses Node.js 24.

```bash
npm install
cp .env.example .env.local   # optional — the site runs with no keys at all
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Commands

```bash
npm run dev                 # local dev server
npm run build               # production build
npm run build:cloudflare    # OpenNext Cloudflare Worker build + data bundle + static pages
npm run start               # run the production server
npm run lint                # ESLint
npm run typecheck           # strict TypeScript check (tsc --noEmit)
npm run check:unused        # knip check for unused files, exports and dependencies
npm run test                # Vitest
npm run validate:data       # structural validation of the repo data files
npm run check:freshness     # overdue-review ratchet (data/freshness-budget.json)
npm run canonicalize:urls   # normalize legacy/manual source URL variants
npm run check               # lint + typecheck + check:unused + test + validate:data + build
npm run collect             # run one collection pass (add -- --dry-run to preview)
npm run audit:sources       # live health check of automatic discovery sources
npm run audit:register      # compare curated source fingerprints
npm run reconfirm:register  # batch-reconfirm unchanged curated records
npm run source-review:batch # inspect or triage staged source reviews in bulk
npm run report:data-quality # summarise register data-quality metrics
npm run mcp                 # run the local editorial MCP server
npm run mcp:public          # run the read-only public MCP server
```

## Repository Layout

```text
src/app/            App Router pages and read-only API routes
src/components/     UI, layout, and visualisation components
src/lib/            data service, validation, analysis helpers
src/lib/pipeline/   collector: sources, extract, classify, orchestrate
src/mcp/            local editorial and public read-only MCP servers
src/types/          shared domain types
public/data/        public-safe canonical data served directly as open JSON
data/               editorial register/data, collector state, reviews, coverage
scripts/            collector, source audits, validation and migrations
design/             shared design tokens (colour, type) for Policai, Policai A2J, and Policai Audit
docs/               operational documentation
apps/probono/       independent Pro Bono dashboard (a2j.policai.org) and worker packages
apps/audit/         independent Policai Audit app (audit.policai.org) on Cloudflare Workers + Neon Postgres
ops/host/           guarded host dispatcher for the Pro Bono jobs on the maintainer's server
```

Policai A2J ([a2j.policai.org](https://a2j.policai.org)), built from the Pro Bono Radar
application, shares source history with Policai but retains separate packages,
PostgreSQL data and production releases. Follow its [application guide](./apps/probono/README.md)
for installation and checks. Its site runs on Cloudflare Workers; its database and
jobs run on the maintainer's server through the [host dispatcher](./ops/host/README.txt).

Policai Audit ([audit.policai.org](https://audit.policai.org)) lives in `apps/audit/`
with its own manifest, lockfile, and Cloudflare Worker (`policai-audit`). It reads the
public `/data/audit-catalog.json` projection from `policai.org` and stores customer
audit packs, workspaces, and drift alerts in Neon Postgres (Sydney) via Hyperdrive,
with Stripe billing and Postmark email. See [apps/audit/AGENTS.md](./apps/audit/AGENTS.md).

## Open data

Everything the site shows is also available as plain JSON, for example:

- `https://policai.org/data/policies.json`
- `https://policai.org/data/developments.json`
- `https://policai.org/data/timeline.json`
- `https://policai.org/data/audit-catalog.json`

Read-only route handlers serve policy, agency, and timeline JSON. They apply the
same public verification filters as the site.

The [public API and MCP guide](./docs/api.md) lists the supported endpoints,
filters, response formats, and MCP tools.

## Operations Docs

- [Documentation index](./docs/README.md)
- [Public API and MCP](./docs/api.md)
- [Collector operations guide](./docs/collector.md)
- [Information trust model](./docs/trust-model.md)
- [Architecture](./docs/architecture.md)
- [Scripts overview](./scripts/README.md)
- [Agent instructions](./AGENTS.md)

## Deployment

[policai.org](https://policai.org) is served from Cloudflare Workers through OpenNext. Data is bundled into the Worker at build time, so every commit to `main`, data included, redeploys it through Cloudflare Workers Builds. See [docs/hosting-argus.md](./docs/hosting-argus.md). The collector runs daily on the maintainer's server and opens a collection PR that auto-merges once checks pass. It retrieves browser-only candidate pages through a self-hosted Firecrawl instance and classifies candidates with the local Clef model. See [docs/collector.md](./docs/collector.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Data corrections are especially welcome: every record links its official source, and `npm run validate:data` checks structure before CI does.

## License

[AGPL-3.0](LICENSE) covers the root Policai application (`policai.org`) and everything outside `apps/audit/`.
`apps/audit/` (Policai Audit) is proprietary software of Tideflow Pty Ltd under [apps/audit/LICENSE](apps/audit/LICENSE), not AGPL-3.0.
