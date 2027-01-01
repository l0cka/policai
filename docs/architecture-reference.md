# Architecture, Data Model, and Codebase Reference

This reference holds the codebase layout, tech stack, data model, domain types,
data-editing contract, environment variables, and code conventions for the root
Policai application. For architectural boundaries, file locking, and Workers
bundling see [architecture.md](./architecture.md); for verification tiers and
publication gates see [trust-model.md](./trust-model.md).

## Overview and Tech Stack

Policai is an Australian AI policy tracker. It keeps a curated register of AI
policy, regulation, governance and court guidance across federal, state and
territory jurisdictions, and an automated "developments" feed of newly detected
policy activity.

**Git is the database.** All canonical data is JSON committed to this
repository (`public/data/`, `data/`). The deployed site only reads that data.
[policai.org](https://policai.org) runs on the Cloudflare Worker `policai`. At
build time `scripts/bundle-data.mjs` writes `data/` and `public/data/` to
`.open-next/bundled-files.txt`, which `worker.mjs` imports as a Wrangler `Text`
module and registers on `globalThis[Symbol.for("policai.bundledFiles")]`.
Workers Builds redeploys on every push to `main` that changes files outside
`apps/probono/` and `apps/audit/`, so a data commit is public once its build
finishes. Collection runs daily on GitHub Actions and opens a collection PR that merges
once the maintainer approves it and checks pass. There is no runtime database,
no auth, and no admin dashboard.

- **Framework:** Next.js 16 (App Router) with React 19
- **Language:** TypeScript 5 (strict mode)
- **Styling:** Tailwind CSS 4 with CSS variables; shadcn/ui (New York) on Radix
- **Data:** public-safe JSON in `public/data/`; editorial and collector JSON in
  `data/`, all canonical and versioned
- **Retrieval:** plain HTTP first; self-hosted Firecrawl for `html-index`
  listing pages and candidate pages, falling back to headless Chromium
  (Playwright); RSS, register and document sources never read their own page
  through Firecrawl. Every path sends the collector identity
  `Policai/1.0 (+policai.org)` (`src/lib/pipeline/identity.ts`; see Collector
  identity below) and passes through one `HostGate`
  (`src/lib/pipeline/host-gate.ts`: robots.txt, a 2 s gap per host,
  `Retry-After`, a per-run breaker; [collector.md](./collector.md) "Politeness").
  Firecrawl `map` and `crawl` are not used.
- **Analysis:** keyword heuristic by default; the local `clef-flash` model on
  Argus (`src/lib/pipeline/clef-classify.ts`) when `USE_CLEF_CLASSIFIER=1` and
  the GPU and model are available, with keyword rules as the fallback.
  Confidence limits are under Developments in [Data Model and Flow](#data-model-and-flow).
- **Scraping:** Cheerio
- **Testing:** Vitest (+ Testing Library)
- **Hosting:** Cloudflare Workers through OpenNext (`npm run build:cloudflare`,
  `wrangler.jsonc`)
- **Automation:** a daily scheduled collector run on GitHub Actions ([collector-argus.md](./collector-argus.md))

**Collector identity:** The collector identifies itself as
`Policai/1.0 (+policai.org)` on every retrieval path. A refusal of that
identity is a block we respect: the source moves to manual tracking. No source
carries an identity exception. Granting one needs Daniel's approval.

## Project Structure

```text
src/
├── app/
│   ├── page.tsx                  # Policy register (server component → client PolicyBrowser)
│   ├── developments/page.tsx     # Automated developments feed
│   ├── this-week/page.tsx        # Weekly verified developments, legislative stages, and upcoming dates
│   ├── legislation/page.tsx      # Bills, Acts and legislative instruments with lifecycle stages
│   ├── rule-finder/page.tsx      # Interactive rule-scope finder over reviewed instruments
│   ├── following/page.tsx        # Browser-local jurisdiction/theme follow list and scoped feeds
│   ├── courts/                   # Court AI guidance view + requirements.json projection
│   ├── analysis/                 # Analysis index, [slug] pieces and tombstones, feed.xml (Atom)
│   ├── coverage/                 # Coverage map: themes by jurisdiction (see ui-reference.md)
│   ├── timeline/                 # Timeline visualisation
│   ├── approve/                  # Editor passkey signing (/approve) and passkey registration (/approve/register)
│   ├── methodology/              # Verification method and public machine-feeds index
│   ├── status/                   # Source health (/status), refusing sites (/status/refusals), reuse terms (/status/reuse)
│   ├── feed.xml/                 # Primary Atom feed of public developments
│   ├── feeds/                    # Per-jurisdiction and per-theme Atom + JSON Feed 1.1 routes
│   ├── data/                     # Filtered public JSON projections (policies, developments, timeline, agencies, audit-catalog)
│   ├── not-found.tsx             # Site 404 with onward links
│   ├── error.tsx                 # Route error boundary with retry (see ui-reference.md)
│   ├── global-error.tsx          # Root-layout error boundary, self-contained document (see ui-reference.md)
│   ├── agencies/                 # Temporary 307 to apsaitracker.app (owner's permission; force-dynamic
│   │                             #   so no CDN caches it). To withdraw, restore notFound()
│   ├── policies/[id]/            # Policy detail (server) + client tabs
│   └── api/                      # Public read API + authenticated write routes:
│                                 #   policies, policies/[id], policies/[id]/markdown, agencies,
│                                 #   timeline, network, status, developments, legislation,
│                                 #   court-requirements, rule-finder, analysis,
│                                 #   signal/reviews (Bearer token), approvals (passkey signed)
├── components/                   # UI, layout, visualisation, and browser WebMCP components
├── lib/
│   ├── data-service.ts           # File-backed reads/writes over the repo JSON
│   ├── file-store.ts             # JSON I/O; reads the build-time bundle on Workers, disk elsewhere
│   ├── validate-data.ts          # Data schema enforcement (used by CI + collector)
│   ├── validate/                 # Modular validators (articles, collector, court-requirements, coverage, dta-framework, obligations, primitives, verification)
│   ├── obligations.ts            # Audit catalog projection builder (/data/audit-catalog.json)
│   ├── legislation/              # Lifecycle model, parliamentary progress, and FRL/state bill parsers
│   ├── rule-finder/              # Rule-scope parsing, questions, and exports
│   ├── watch-coverage/           # Watch body registry, discovery, refusals, reports, and site-reuse
│   ├── articles.ts               # Article frontmatter parser, standard notice text, citation state
│   ├── article-figures.ts        # Figure blocks in article bodies, register chart counts
│   ├── article-baseline.ts       # Reads the base revision of data/articles/ from Git
│   ├── analysis.ts               # Deterministic relevance/summary helpers
│   ├── related-policies.ts       # Ranked related instruments for /policies/[id] (see ui-reference.md)
│   ├── scraper-filter.ts         # Keyword heuristics shared by the pipeline
│   ├── source-ingest.ts          # Curated publish path (used by the MCP server)
│   └── pipeline/                 # Collector: sources.ts, sources-states.ts, sources-directory.ts, extract.ts, classify.ts, clef-classify.ts, firecrawl.ts, collect.ts
├── mcp/                          # Local editorial and public read-only MCP servers
└── types/index.ts                # All shared domain types

public/data/                      # Public-safe canonical data served directly
data/                             # Editorial register/data, state, reviews, coverage
data/articles/                    # Written pieces, one <slug>.md each (see articles-reference.md)
scripts/                          # collector, audits, validation, migrations
docs/                             # collector.md + docs index
```

## Data Model and Flow

1. **Register** (`data/policies.json`): curated policy records. Changed only
   through explicit editorial approval (human or MCP-assisted).
   `/data/policies.json` and API/site reads expose only verified, non-trashed,
   non-withheld records. The collector never writes it. The host wrapper
   `ops/collector/policai-collect.sh` fails a collection run that changes it.
   `validate:data` fails a PR that changes what readers see of a published
   policy, timeline event or development unless a passkey-signed decision on
   that PR covers it (`src/lib/signed-record-changes.ts`;
   [collector.md](./collector.md)).
   A `legislation` or `regulation` record may carry `legislative`: its official
   id (APH bill id, Federal Register title id, or a state register URL) and
   dated, sourced lifecycle events (introduced, referred, passed, assented,
   registered, tabled, commenced, amended, repealed, and the ends: lapsed,
   withdrawn, negatived, disallowed). `src/lib/legislation/model.ts` replays
   the events through one transition function; `validate:data` fails on an
   out-of-order event, a `status` that disagrees with the events, or a
   `commenced`, `amended` or `repealed` record date that is none of that kind's
   events. Every non-trashed `legislation` record must carry it (snapshots in
   approved or published source reviews are exempt); on `regulation` it is
   optional, because registered eSafety industry codes and consultations are
   not Federal Register instruments.
2. **Developments** (`data/developments.json`): automated radar feed. Each
   entry has provenance (`sourceId`, `url`), a relevance score, and a
   `classification` label: `heuristic` (deterministic keyword rules, the
   default), `ai` (local Clef classification, active when
   `USE_CLEF_CLASSIFIER=1`), or `curated` for promoted register entries. Both
   classifier paths cap stored and displayed confidence at 0.65
   (`MACHINE_CONFIDENCE_CAP`) and show as "Needs review". Direct-document
   change detections on tracked records carry `relevanceScore: 1`. That score
   records change-certainty for a known instrument, not classifier confidence,
   and these detections are equally editor-gated. `/data/developments.json`
   filters dismissed entries. Public feed entries render `id={development.id}`,
   so `/developments#<id>` reveals the entry past the other tab and filters and
   moves focus to the revealed row; dismissed rows never reach the browser.
   [editorial-policy.md](./editorial-policy.md) allows those fragment links.
3. **Editorial directories** (`data/timeline.json`, `data/agencies.json`,
   `data/commonwealth-agencies.json`): may contain records awaiting review and
   are never served statically; `/data/*.json` route handlers apply public
   verification filters.
   The DTA framework artifact is also editorial and is withheld whenever its
   related register policy is withheld.
4. **Collector** (`src/lib/pipeline/collect.ts`): a pure orchestrator. It
   fetches sources, extracts candidates, diffs them against
   `data/watch-state.json`, classifies them, and returns developments, review
   candidates, state and meta. The CLI (`scripts/collect.ts`) persists them. On
   Argus it also reads and stages the collector's host state and outbox
   (`POLICAI_COLLECTOR_STATE`, `scripts/collect-run.ts`), so an unmerged
   collection PR loses nothing. Every fresh-vs-stored fingerprint comparison
   uses `matchesRetrievedContent` (pending document candidates, ordered
   re-staging, re-approval `reviewedDate`, adoption-path snapshot gate, and
   register audit `--write-evidence`). HTML fingerprints under the current,
   #244 and pre-#195 schemes stay structurally disjoint (`publicationDates` /
   `date-platform:` / neither), so a page that gains `dcterms.created` or a
   Drupal generator after its current fingerprint was stored reads as changed
   ([collector.md](./collector.md)).
5. **Review**: high-confidence detections are staged in
   `data/source-reviews.json`; a separate approval action is required before
   publishing creates a register record. Changed direct-document sources stage
   a version-specific review with `targetPolicyId`, temporarily withhold the
   existing policy publicly, and update that policy in place after approval.
6. **Coverage**: automatic sources report usable-content health in
   `public/data/meta.json`; protected sources are tracked in
   `data/source-monitoring.json`.
   **Reuse terms** (`data/site-reuse.json`, parsed by
   `src/lib/watch-coverage/site-reuse.ts`): one entry per body host with what
   its copyright page permits (`stated` with a Creative Commons id,
   `all_rights_reserved` or `custom` terms, plus `termsUrl`; or `not_stated` /
   `refused` with a note) and `checkedAt`. `validate:data` errors on a host no
   body owns and warns on an unchecked body host. Shown at `/status/reuse` and
   as "Site reuse terms" on `/policies/[id]`. Re-check with
   `npm run survey:site-reuse -- --out=<file>` on the collector host (declared
   identity, robots.txt, 2 s gap); the survey only gathers evidence, an editor
   writes the file.
   **Rule scope** (`data/rule-scope.json`, parsed by
   `src/lib/rule-finder/scope.ts`): one entry per register record, kept outside
   `policies.json` so it never changes a record's revision hash. A `rule` gives
   its `legalForce` (binding, government_mandatory, expectation, voluntary,
   proposed), the audiences it `appliesTo`, and a `scope` citation quoting the
   instrument's own words with a pinpoint; a `not_a_rule` entry (strategy,
   report, funding program) carries a note. `review` is `draft` until an editor
   approves it on a decision card, then `reviewed` with `reviewedBy`. Only
   reviewed rules reach `/rule-finder`, which returns 404 while there are none.
   `validate:data` errors on an unknown record, a review date in the future
   (Australia/Sydney), or a proposed record not marked proposed, and warns with
   a count of unscoped records. The finder reports
   what an instrument says about whom it covers; it never says whether a reader
   complies.
   **Court answers** (`data/court-answers.json`, resolved by
   `src/lib/court-answers.ts`): short editorial answers to four set questions
   for each court instrument, shown on its record and compared on `/courts`.
   Each answer names the court requirements it rests on in `basis`, and
   `basisHash` fingerprints their quotes. `review` is `draft` until an editor
   checks the entry, then `reviewed` with `reviewedBy`; drafts are never shown.
   A reviewed answer is still withheld as "Awaiting review" while any
   requirement behind it is not public or its quote has changed.
   `follows` covers a court that adopts another court's instrument. A `none`
   answer says the register records nothing on that question.
7. **Freshness**: register source fingerprints are checked with
   `npm run audit:register`; changed content marks a record stale until
   editorial re-verification. Separately, a record whose manual verification is
   older than 90 days stays public but is shown as "Review due"; the same holds
   for timeline events and editor-verified developments.
   `npm run check:freshness` (CI, weekly) fails when overdue policies, timeline
   events or developments exceed their ratchet in `data/freshness-budget.json`.
   `npm run reconfirm:register -- propose --kind=policy|timeline|development`
   (`.github/workflows/reconfirm.yml`) batches due records whose source is
   unchanged for one passkey approval; see [collector.md](./collector.md),
   "Re-confirming due records".
8. **Articles** (`data/articles/<slug>.md`): Policai's written analysis. See
   [articles-reference.md](./articles-reference.md) and
   [editorial-policy.md](./editorial-policy.md).

See [collector.md](./collector.md) for operations.

## Key Domain Types

Defined in `src/types/index.ts`; import them from `@/types`. The one exception
is `ThemeId`, which `src/lib/themes.ts` defines next to its vocabulary; import
it, `THEMES` and the theme helpers from `@/lib/themes`.

- **Jurisdiction:** `federal | nsw | vic | qld | wa | sa | tas | act | nt`
- **PolicyType:** `legislation | regulation | guideline | framework | standard | practice_note | policy | tool | funding_program`
- **PolicyStatus:** `proposed | active | amended | superseded | closed | repealed | trashed` (unverified and `trashed` records are hidden from public register reads; `superseded` records carry `supersededBy`)
- **Policy:** register entity (with optional `supersededBy`, `lastReviewedAt`)
- **ThemeId:** `Policy.themes[]` entries, keys of `THEMES` in
  `src/lib/themes.ts`, the controlled topic vocabulary the Editorial Manager
  owns (issue #305). Every record, trashed or not, has 1 to 5 unique themes. A
  listed theme on fewer than 2 non-trashed register records is a
  `validate:data` error. A listed theme on fewer than 2 public records is only
  a warning, because withholding a record for an update review, or an
  unverified record, can cause it during an ordinary collection run. The
  real-data test (`src/lib/validate-themes.test.ts`) asserts the register count
  only, so CI fails on the same condition as `validate:data`. Adding, renaming
  or removing a theme is an editorial decision made in a PR that edits
  `src/lib/themes.ts`. A new theme must be on at least 2 records in the same
  PR. Renaming or removing a theme needs a rerunnable data migration of
  `data/policies.json` in the same PR. `tags` stay free-form keywords for
  search, `keywords` metadata, related records and the courts view; they are
  not themes. `/coverage` charts records by `themes` and jurisdiction, and
  `/api/network` connects records that share `themes`.
- **PolicyDate:** `Policy.dates[]` entries, `type` (`POLICY_DATE_TYPES`),
  calendar `date`, required `precision` (`day | month | year`; month/year dates
  anchor on the first day and never render a day), optional `primary` and
  `source`. Exactly one date is primary and backs `effectiveDate`.
- **Deadline date types** (`DEADLINE_DATE_TYPES`):
  `consultation_closed | compliance_due | scheduled_review`, dates that fall
  due on an instrument rather than change it. They cannot be primary; future
  ones feed the homepage "Upcoming deadlines" rail and `/this-week`
  (`src/lib/this-week.ts`). Values are editorial, source-verified entries like
  any other date.
- **Development**, **CollectionMeta:** feed and collector metadata
- **TimelineEvent**, **Agency**, **SourceReview**, **McpAuditLog**

Use the display-name helpers (`getPolicyTypeName()`, `getPolicyStatusName()`,
`getJurisdictionName()`) for untrusted strings, and the `--status-*` colour
tokens from `design/tokens.css` (the `StatusPill` in
`src/components/policy-indicators.tsx` applies them).

## Editing Data

- Change the relevant canonical file in `public/data/` or `data/` (or use the
  MCP tools), then run `npm run validate:data`.
- Every policy needs a real, verified `sourceUrl` (https, `.gov.au` or
  allow-listed host) and accurate dates. If a day-level date can't be verified,
  say so in `content` rather than inventing precision.
- Mark replaced instruments `superseded` (+ `supersededBy`) and dead
  consultations `closed`; don't delete history.
- Stamp `lastReviewedAt` when you have verified a record against its source.
- Give every policy 1 to 5 `themes` from `src/lib/themes.ts`. Collector and
  staged drafts carry `themes: []`, and approval and publication refuse a
  policy without themes, so propose a new policy (`propose_source_decision`)
  with an explicit `proposedRecord` that sets them. Re-verification drafts keep
  the record's existing themes. `npm run validate:data` runs both
  `validatePolicyThemes` and `validateThemeCoverage`
  (`scripts/validate-data.ts`; `src/lib/validate-data-script.test.ts` fails if
  either call is removed). Publication also refuses an approved snapshot whose
  themes were emptied, set to an unknown id, omitted, nested (a non-string
  entry is named by type and JSON value, not as an unknown theme id), or grown
  past five, and does not call `createPolicy` or `updatePolicy`
  (`src/lib/source-ingest-workflow.test.ts`). Through MCP, `list_themes`
  (read-only) returns each key and label from `THEMES` with the per-record and
  per-theme limits. When a record has theme errors, the last error for that
  record ends with `; valid theme ids are <keys>` (not a separate
  `<id>: valid theme ids are <keys>` line). Approve and publish refusals join
  those errors, so they name the keys too.

## Environment Variables

None are required to run the site or collector. Optional (see `.env.example`):

```bash
POLICAI_SIGNAL_TOKEN=          # HTTPS /api/signal/* Bearer token (Grok Bot product path)
POLICAI_SIGNAL_GITHUB_TOKEN=   # Worker secret; Signal POST and /api/approvals commit changed files through GitHub
POLICAI_SIGNAL_COMMIT_TARGET=  # pr (default) | main for Signal persistence
POLICAI_SIGNAL_GITHUB_REPO=    # optional owner/repo for Signal persistence (default: l0cka/policai)
POLICAI_SIGNAL_REVIEWERS=      # allowlist for Signal dismiss actions (default: Daniel Alkurdi,Daniel)
POLICAI_MCP_WRITE=             # 1 = npm run mcp registers its write tools; unset, the server is read-only
POLICAI_MCP_ADMIN_TOKEN=       # signal:reviews recovery apply only (laptop recovery; not the bot path)
AUDIT_REGISTER_TIMEOUT_MS=     # per-attempt timeout in ms for audit-register.ts (default: 45000)
AUDIT_REGISTER_ATTEMPTS=       # attempts for audit-register.ts (default: 2)
AUDIT_REGISTER_RETRY_DELAY_MS= # retry backoff in ms for audit-register.ts (default: 1000)
USE_CLEF_CLASSIFIER=           # 1 = score relevance with local clef-flash instead of keyword rules (collection host only)
FIRECRAWL_URL=                 # self-hosted Firecrawl base URL, defaults to http://127.0.0.1:3003
POLICAI_CORS_ORIGIN=           # optional single CORS origin for public API routes (default: *)
POLICAI_API_BASE_URL=          # optional API base URL for npm run mcp:public (default: https://policai.org)
POLICAI_ARTICLES_DIR=          # read articles from this directory instead of data/articles (previews only)
NEXT_PUBLIC_POLICAI_AUDIT_LIVE= # true = enable navigation links to https://audit.policai.org
```

Clef needs no key: it talks only to Ollama on `127.0.0.1:11434`. The retired
cloud variables (`USE_CLAUDE_CLASSIFIER`, `CLASSIFIER_BASE_URL`,
`CLASSIFIER_API_KEY`) make the host wrapper refuse to run.

## Code Conventions

- PascalCase components; camelCase functions/variables; types centralised in
  `@/types`.
- Use `readJsonFile`/`writeJsonFile` from `@/lib/file-store`;
  `cleanHtmlContent` from `@/lib/utils`.
- Public pages read via `src/lib/data-service.ts` server-side; keep interactive
  parts in client components fed by server props.
- API routes are read-only and export named HTTP methods with
  `NextResponse.json()`.
- For the header collection strip, server/client import boundary, and theme
  initialisation conventions, see [ui-reference.md](./ui-reference.md).
- Run `npm run check` before handing off or committing.
