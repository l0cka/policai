# Hosting

policai.org, a2j.policai.org, and audit.policai.org are served from Cloudflare
Workers named `policai`, `a2j`, and `policai-audit`, built with OpenNext. The
Pro Bono database, its jobs and the collector stay on the maintainer's host,
Argus. CI runs on GitHub-hosted runners. Policai Audit stores its data in Neon
Postgres (Sydney) via Hyperdrive. The operational runbook (server topology, units,
cutover and rollback procedure) is kept privately by the maintainer.

## policai.org on Workers

Cloudflare Workers Builds deploys the Worker on every push to `main`,
including auto-merges, which start no GitHub workflow. It runs
`npm run build:cloudflare`, then `npx opennextjs-cloudflare deploy`, with
`NODE_VERSION=24`. A commit that changes only `apps/probono/` or `apps/audit/`
is skipped. The build settings live on the Worker in the Cloudflare dashboard,
not in this repository.

The `build` job in `.github/workflows/pull-request-checks.yml` runs the same
`npm run build:cloudflare`, the `Pro Bono dashboard` job runs it in
`apps/probono/dashboard`, and the `Audit app` job runs typecheck, tests, and
`npm run build` in `apps/audit` whenever `apps/audit/` or `design/tokens.css`
changes, so a pull request that breaks any app fails its checks before it can
merge and deploy. `npm run build:cloudflare` runs `next build` itself, so the
root and A2J jobs do not also run `npm run build`. None of these CI jobs need
Cloudflare credentials: only the deploy step talks to Cloudflare.

Workers have no project filesystem, so `scripts/bundle-data.mjs` writes
`data/` and `public/data/` to `.open-next/bundled-files.txt` outside
`.open-next/assets/`. `wrangler.jsonc` loads it as a Wrangler `Text` module
(`rules`), and `worker.mjs` imports it once and registers it on
`globalThis[Symbol.for("policai.bundledFiles")]` without touching `env.ASSETS`
or exposing unfiltered editorial files publicly. Every commit to `main`, data
included, is public only after its build deploys, about three minutes after the
merge.

Pages prerendered at build are served as static files, without starting the
Worker: `scripts/static-pages.mjs` copies their HTML into the assets and
restates the site-wide security headers in `_headers`. Redirects, 404s and
routes that render per request (the API) still run
the Worker. Two zone rules on policai.org, kept in the Cloudflare dashboard,
go with this:

- Redirect rule "www to apex": `http.host eq "www.policai.org"` redirects
  301 to `concat("https://policai.org", http.request.uri.path)`, keeping the
  query string. Static pages never reach the redirect in `next.config.ts`.
- URL rewrite "Next navigations to the Worker":
  `http.host eq "policai.org" and any(http.request.headers["rsc"][*] eq "1")`
  rewrites the path to
  `concat("/_rsc", http.request.uri.path)`. The asset server ignores headers
  and query strings, so without it an in-site click gets the page's HTML,
  not its RSC payload, and Next falls back to a full page load.
  `wrangler.jsonc` omits `run_worker_first`, so unmatched `/_rsc/*` paths fall
  through directly to `worker.mjs`, which strips the prefix.

The routes for `policai.org/*` and `www.policai.org/*` are in
`wrangler.jsonc`. The workers.dev URL is off, so the approval write
API answers only on policai.org. There is no rollback to Argus: the Policai server
there is retired, and the host dispatcher no longer builds it.

The Worker also rebuilds `main` every night at 00:05 Sydney time, so pages
that count from today stay current when collection stalls. Its cron triggers
are in `wrangler.jsonc`; `scheduled` in `worker.mjs` POSTs the Workers Builds
deploy hook "Daily rebuild (Sydney midnight)", whose URL is the Worker secret
`DEPLOY_HOOK_URL`.

### Keeping pages cached in Sydney

Cloudflare caches the static pages separately in each location, and a page
nobody there has opened lately, or since the last deploy, is not in it. The
first reader in Sydney then waited 206 to 276 ms for the server instead of
about 10 ms (measured 27 Dec 2026). Workers Cache did not help in the same
test, and zone Cache Rules do not cover what a Worker serves.

The Worker `policai-edge-warmer` (`ops/edge-warmer/`) loads every page in the
sitemap from Sydney every 15 minutes. It has no route or workers.dev URL. Each
run logs its hits, misses and locations to Workers Logs, and fails if a page
does. A deploy can still leave pages uncached until the next run.

Its Workers Builds project deploys `ops/edge-warmer` on pushes to `main` that
change that folder. To stop it, delete the Worker; the site does not depend on
it. `.github/workflows/edge-cache-check.yml` measures hits and misses from a
GitHub-hosted runner, which is usually in the US.

`/api/approvals` reads the Worker secret `POLICAI_SIGNAL_GITHUB_TOKEN`, set with
`wrangler secret put` or in the dashboard. The name is left over from the retired
Signal API. It is a fine-grained personal access token of the `l0cka-bot`
account, limited to `l0cka/policai`, with an expiry. It needs only these
repository permissions:

| Permission | Access | Used by |
| --- | --- | --- |
| Contents | Read and write | `/api/approvals` appends to the `editor-approvals` branch (`src/lib/approval-mailbox.ts`) |
| Metadata | Read | Required by GitHub for every fine-grained token |

It needs no Actions, Workflows, Administration or Secrets access, and no
access to other repositories. The "Protect main" ruleset still applies to it,
so it cannot push `main`. Rotate it before it expires: create the new token,
run `wrangler secret put POLICAI_SIGNAL_GITHUB_TOKEN` in the repo root, then
revoke the old one.

## a2j.policai.org on Workers

Workers Builds deploys the `a2j` Worker from `apps/probono/dashboard` on
pushes to `main`. Its routes for `a2j.policai.org/*`
and `probono.policai.org/*` are in `apps/probono/dashboard/wrangler.jsonc`;
`middleware.ts` redirects the old probono name.

The Worker reads the Pro Bono database on Neon through Hyperdrive. There is no
rollback to Argus: the dashboard container there is retired, and the host
dispatcher no longer builds it.

### a2j-pipeline

The Worker `a2j-pipeline` (`apps/probono/worker/wrangler.jsonc`, entry
`src/cloud/worker.ts`) writes that database. It has no public address and runs
on cron, in UTC:

| Cron | Job |
| --- | --- |
| `0 20 * * *` | Ingest: read every active source (6 am Sydney, 7 am in daylight saving) |
| `20 */4 * * *` | Enrich: classify up to 40 new items with Inkling 2 Small on Workers AI |
| `45 20 * * *` | Verify: check stored deadlines against their pages, no model |
| `5 21 * * *` | Back up: every table as gzipped JSON in the R2 bucket `a2j-backups`, kept 35 days |

Each run logs one JSON line, and a failed run shows as a failed cron event in
the Cloudflare dashboard. `https://a2j.policai.org/api/status` shows each
source's health.

Listing and article pages are read with a plain request first. If the site
refuses it, the read ends there. Otherwise Browser Run renders the page, since
many of these sites build it in the browser. Every request carries
`Policai/1.0 (+policai.org)`.

Before the first request to a host, each run reads its robots.txt
(`src/cloud/robots-gate.ts`) with the main collector's parser and rules: the
`Policai` group, else `*`; a missing or unreachable robots.txt allows. A
disallowed URL is never requested. A disallowed source fails with that reason,
and a disallowed article keeps what its feed or listing gave. Two things differ
from the main collector: robots.txt is not stored between runs, and
`Crawl-delay` is not applied.

Its Workers Builds project deploys on pushes to `main` that change
`apps/probono/worker/`, `apps/probono/db/migrations/` or
`apps/probono/RUNBOOK.md`, the enrichment prompt.

**The live tables are in the schema `a2j`, not `public`.** The retired
`probono-neon-sync.timer` on Argus drops and rebuilds `public`, which would
delete the Worker's writes. The Worker's first run renames `public` to `a2j`,
creates an empty `public`, and sets the database role's `search_path` to
`a2j, public`, so unqualified queries from both Workers reach the live tables
(`src/cloud/schema.ts`).

To change the live data or schema, add an idempotent file to
`apps/probono/db/migrations/` and list it in `MIGRATIONS` in
`src/cloud/worker.ts`. The next run applies it once and records it in the table
`pipeline_migrations`.

To go back to Argus, delete the Worker's cron triggers, then run
`DROP SCHEMA public CASCADE; ALTER SCHEMA a2j RENAME TO public;` and
`ALTER ROLE neondb_owner IN DATABASE neondb RESET search_path;` in Neon. The
next Argus sync then replaces the data with the Argus copy, so anything the
Worker wrote is lost unless it is copied back first.

## audit.policai.org on Workers

Policai Audit lives in `apps/audit` as an independent Next.js + OpenNext
Cloudflare Worker (`name: "policai-audit"`, route `audit.policai.org/*` in
`apps/audit/wrangler.jsonc`, entrypoint `apps/audit/worker.mjs`). It is
database-isolated from both `policai.org` (static Git-backed JSON) and
`a2j.policai.org` (Pro Bono Radar Postgres):

- **Database:** Separate Neon PostgreSQL 18 project in AWS Sydney
  (`ap-southeast-2`), bound via Cloudflare Hyperdrive (`HYPERDRIVE_AUDIT`).
  Apply `apps/audit/db/migrations/0001_init.sql` through
  `0004_enterprise_tracker.sql` before cutover.
- **Worker secrets:** Set via `wrangler secret put` (in `apps/audit`) or the
  Cloudflare dashboard: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `POSTMARK_SERVER_TOKEN`, `AUDIT_DRIFT_SYNC_SECRET`, and optionally
  `AUDIT_DOWNLOAD_TOKEN_SECRET`, `AUDIT_FROM_EMAIL`, `AUDIT_APP_ORIGIN`,
  `LEGAL_ENTITY_FOOTER`, and `POLICAI_CATALOG_URL`.
- **Stripe webhook:** Point a Stripe endpoint at
  `https://audit.policai.org/api/webhooks/stripe` subscribed to
  `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  `customer.subscription.created`, `customer.subscription.updated`,
  `customer.subscription.deleted`, and `charge.refunded` (voids the pack credit
  code when a pack payment is fully refunded). Both Checkout flows set
  `consent_collection[terms_of_service]=required`, which Stripe rejects until a
  Terms of Service URL is set under Settings, Public details. That account
  setting belongs to Tideflow PM, which shares the Stripe account, so both flows
  also send `custom_text[terms_of_service_acceptance][message]` linking to
  `https://audit.policai.org/terms` and `/disclaimer`.
- **Daily SHA-256 drift cron:** `apps/audit/wrangler.jsonc` schedules
  `30 13 * * *` and `30 14 * * *` UTC; `apps/audit/worker.mjs` fires whichever
  matches 00:30 Sydney time (25 minutes after `policai.org`'s nightly rebuild)
  and invokes `POST /api/internal/drift-sync` with `X-Policai-Drift-Secret`.
- **Public CTAs on `policai.org`:** Kept off by default until cutover; set
  `NEXT_PUBLIC_POLICAI_AUDIT_LIVE=true` on the `policai` Workers Builds project
  once `audit.policai.org` is live.

## Argus

A timer on Argus runs a guarded dispatcher that keeps the Pro Bono release
checkout at `main` and rebuilds the worker image the ingest, enrichment and
deadline-check timers run. The rest of this page describes that deploy path.

### Cadence

The pull timer, `policai-pull.timer`, fires every 2 minutes with up to
15 seconds of random jitter. A run that finds nothing to deploy takes about
10 seconds. A merged commit goes live on the next cycle that finishes, so
allow a few minutes, plus build time for code changes.

### Lane routing

Each cycle, the dispatcher compares the new `main` with the deployed
commit and routes each changed path by the first matching row of `ROUTES`
in `ops/host/dispatcher.py`. A change set rebuilds the worker image when
any of its paths selects the lane. Otherwise the checkout fast-forwards to
the new commit with no build, so it holds the new commit after every
verified cycle either way.

| Changed paths | Result |
| --- | --- |
| Test files (`*.test.ts`, `*.test.tsx`, any `__tests__/` directory) | Fast-forward only |
| Markdown outside any `public/` directory | Fast-forward only |
| `apps/probono/dashboard/` (the a2j Worker, built by Cloudflare) | Fast-forward only |
| Any other path under `apps/probono/` | Rebuild the worker image |
| Any other path | Fast-forward only |

The default is a fast-forward because the worker image is built from
`apps/probono/worker` alone, which `validate_compose` enforces, so a path
outside `apps/probono/` cannot change it.

The host runs a copy of the dispatcher that only a reviewed install
refreshes. The reviewed install of #550 on 26 October 2026 put this routing
on the host. The RETIRED RUNTIMES section of `ops/host/README.txt` is the
procedure for that install window. The invariant behind the no-lane rows is in
[`ops/host/README.txt`](../ops/host/README.txt).

### Health gate and failure

A deploy counts as done only when the database identity, the worker
image and the loopback-only Postgres listener check out after activation
and the dispatcher reports `verified: true`. That result line also names
the commit it deployed:

```json
{"verified": true, "activated_lanes": ["probono"], "main": "<sha>", "heads": {"probono": "<sha>"}}
```

`activated_lanes` is `["probono"]` when the worker image was rebuilt and
empty when the cycle only fast-forwarded. `main` is the commit the cycle
resolved and deployed, and `heads` is the commit the checkout now holds. To confirm a merge went
live, look for a verified run whose `main` is the merge commit or a later
commit on `main`, not for a run that happened after the merge. A failed or
refused run prints no result and no commit.

A failed deploy writes
a persistent gate. Every later timer cycle then refuses to deploy,
including data-only commits, until a reviewed recovery clears it. Pushing
a fix to `main` does not clear the gate.

Recovery is a manual, reviewed step by the maintainer. The procedure is in
[`ops/host/README.txt`](../ops/host/README.txt) under "FAILURE / RECOVERY".

### What this means for contributors

- Merging to `main` deploys each site it touches through Workers Builds and,
  for code changes under `apps/probono/` outside `dashboard/`, the Pro Bono
  worker image (see Lane routing).
- A red deploy blocks the Pro Bono jobs and every later cycle. Tell the
  maintainer rather than retrying. The sites keep deploying through
  Workers Builds regardless.

The collector runs separately and pushes data commits, which Workers
Builds publishes. See [collector.md](./collector.md).
