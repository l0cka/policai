# Policai Architecture

Policai is a Git-native publishing system for Australian AI policy information.
The deployed Next.js application is a read-only presentation layer over
versioned JSON. Collection and editorial tooling run outside the deployed site
and publish changes through Git.

## Architectural boundaries

```text
Official sources
  -> source catalogue
  -> discovery + retrieval
  -> machine assessment
  -> review queue
  -> editorial approval
  -> canonical register
  -> static site + read-only API
```

The boundaries are deliberately strict:

1. **Discovery is not verification.** A keyword or model match may create a
   radar item or review proposal, but it does not make a record authoritative.
2. **The developments feed is not the policy register.** Developments may be
   unverified and must say so. Register records require explicit editorial
   approval.
3. **Machine output is evidence, not fact.** Model summaries, classifications,
   and inferred fields retain their method and model provenance. They are never
   labelled as verified merely because confidence is high.
4. **Dates are sourced, not invented.** If a publication, issue, commencement,
   or effective date cannot be established from an official source, the draft
   remains incomplete.
5. **Collection freshness includes coverage.** A completed run is not a
   successful run when most due sources failed. Health reporting records both
   the run time and the proportion of sources successfully checked.
6. **Canonical reads fail loudly.** Missing optional state may use an explicit
   default. Invalid canonical JSON is an error and must never silently render as
   an empty dataset.
7. **Canonical writes are atomic.** JSON is written to a temporary file and
   renamed so an interrupted process cannot leave a partially written database.
8. **Data transactions are serialized.** All MCP mutations, non-dry-run
   collection, evidence-writing register audits, and the complete publication
   workflow share a cross-process lock. Atomic renames prevent torn files; the
   transaction lock prevents lost updates. Lock metadata is prepared before an
   atomic hard-link acquisition, healthy waiters wait indefinitely, and only a
   process proven terminated on the same host can be reclaimed. An exclusive
   reclaim marker prevents competing takeovers, and each canonical replacement
   verifies the active ownership token before writing.

## Data ownership

| Data | Owner | Publication rule |
|---|---|---|
| `data/policies.json` | Editorial register | Explicitly approved; public route applies verification and update-review filters |
| `data/developments.json` | Automated radar + editorial annotations | Public route hides dismissed items and leads linked to terminal rejected reviews; verified legacy announcements are projected from the editorial chronology |
| `data/dta-ai-policy-framework.json` | Editorial visualization artifact | Public page/route requires its related policy to remain publicly verified |
| `data/timeline.json` | Editorial chronology | May await review; the public policy timeline emits only verified register-linked lifecycle events |
| `data/agencies.json`, `data/commonwealth-agencies.json` | Editorial directory | Public route removes unverified claims and narrative |
| `public/data/meta.json` | Collector/editorial operations | Records coverage and health, not just timestamps |
| `data/source-reviews.json` | Review workflow | Drafts only; never displayed as canonical facts |
| `data/watch-state.json` | Collector | Retry and source snapshot state |
| `data/source-monitoring.json` | Editorial operations | Manual coverage for sources that cannot be collected reliably |

## Application architecture

- Server Components read repository data through `src/lib/data-service.ts`.
  On Cloudflare Workers there is no project filesystem, so
  `npm run build:cloudflare` ends with `scripts/bundle-data.mjs`, which writes
  `data/` and `public/data/` to `.open-next/bundled-files.txt` outside
  `.open-next/assets/`. `scripts/bundle-projection.mjs` minifies the JSON and
  drops what the Worker never reads: the MCP audit log, the approval ledgers,
  the collector's retry memory and the working notes of closed reviews. A
  Worker read of a new file or field needs a change there. `wrangler.jsonc` loads that file as a Wrangler `Text`
  module (`rules`), and `worker.mjs` imports it once and registers it on
  `globalThis[Symbol.for("policai.bundledFiles")]`. On Workers, `readJsonFile`
  in `src/lib/file-store.ts` and `src/lib/articles.ts` read through
  `src/lib/bundled-files.ts`, which lazy-parses the registered Text bundle once
  per isolate without touching `env.ASSETS` or exposing the unfiltered editorial
  tree as a public asset. `worker.mjs` still answers `/_bundled/*` with a 404 as
  defense-in-depth, strips the `/_rsc` prefix added by the zone URL rewrite for
  Next client navigations (`RSC: 1`), falls back to the stored original image on
  `/_next/image` optimization failures, and triggers the 00:05 Sydney nightly
  rebuild via the two UTC cron triggers (`13:05` and `14:05` UTC) and
  `DEPLOY_HOOK_URL`. Everywhere else, including the CLIs, the MCP servers, tests
  and `next dev`, `src/lib/bundled-files.ts` returns `undefined` and callers
  read the disk. A data change is public only after the deploy that bundles it.
- On policai.org, prerendered pages are static assets that Cloudflare serves at
  the edge without invoking the Worker (`scripts/static-pages.mjs`; zone rules
  in `docs/hosting-argus.md`). `wrangler.jsonc` omits `run_worker_first` and
  keeps the default `auto-trailing-slash` handling so static HTML assets answer
  directly at the edge while unmatched paths (including `/_rsc/*`) fall through
  to `worker.mjs`.
- Client Components receive serialisable props and own only interactive state.
- Route handlers exist for the public JSON API, not as an internal data layer
  for server-rendered pages.
- Editorial policy, agency, and timeline files live outside `public/`;
  `/data/*.json` handlers expose their sanitized public projections.
  Those compatibility routes are force-static, so they render once per deploy
  instead of reading files on every request.
- `src/lib/file-store.ts` is the only canonical JSON file I/O boundary;
  `src/lib/file-lock.ts` writes only ephemeral lock ownership metadata.
  A missing file may use the caller's fallback, but malformed or unreadable
  JSON fails loudly, so canonical data never silently becomes an empty
  dataset. Writes are atomic: pretty-printed JSON goes to a temporary file
  beside the destination and is renamed into place on the same filesystem.
  `withDataMutationLock` (`src/lib/data-lock.ts`, lock file
  `data/.mutation.lock`) serialises data transactions across MCP and CLI
  processes with no timeout, so long collector and audit transactions stay
  serialised. Every write checks the lease just before the rename, so an
  owner whose lock was reclaimed cannot finish a multi-file transaction under
  a newer owner.
- `src/lib/data-overlay.ts` (`runWithDataOverlay`) redirects file-store I/O
  under a repository root to a request-scoped overlay held in
  `AsyncLocalStorage`. Reads come from a caller-supplied `load` (cached per
  path) or earlier overlay writes; writes stay in memory and a write outside
  the root throws. `withDataMutationLock` runs without the lock file there,
  because the overlay is private to the request. The result lists the files
  whose final content differs from the loaded base, keeping the base file's
  trailing newline. Signal POST uses it to compute a decision against a
  GitHub snapshot (see `docs/collector.md`, Policai Signal).
- `src/lib/validate-data.ts` enforces cross-file canonical invariants.
- `src/lib/pipeline/` owns source retrieval, extraction, assessment, collection
  health, and review-proposal creation.
- Binary PDF and DOCX responses retain their original bytes and are converted
  to text before classification or source-ingest analysis. Legacy DOC and RTF
  instruments require a verified manual transcription.
- HTML/XML source fingerprints retain normalized text plus linked-resource
  targets and, for policy documents, the linked response hashes. This prevents
  silent same-URL instrument replacement. Discovery indexes and feeds disable
  linked-document hashing; attachment bytes are fingerprinted only when
  retrieving canonical document or candidate pages.
  Those in-memory attachment responses also participate in extraction: every
  linked instrument must be readable before the landing page is healthy, and
  its extracted text is included in assessment.
  HTML policy fingerprints are scoped to semantic content and relevant
  instrument links so site chrome does not create false changes.
- Existing tracked records blocked by browser challenges can use the local MCP
  browser-capture path. It fingerprints normalized semantic page text and
  exact linked-document bytes, records reviewer provenance without local file
  paths, and requires a fresh matching capture at approval and publication.
  It cannot introduce a new register record or skip the editorial gates.
- `src/lib/register-audit.ts` compares official-source fingerprints and marks
  changed or confirmed-missing records stale without automatically
  re-verifying them. Browser and server capture composites are compared only
  through matching linked-document evidence; incompatible representations are
  reported without marking the record changed. Temporary retrieval failures
  remain operational alerts.
- `src/lib/source-url.ts` and `src/lib/pipeline/fetch.ts` enforce the outbound
  source boundary: HTTPS allow-listing, standard-port restrictions, private
  address blocking, DNS-to-socket pinning with failover across every validated
  address, DNS resolution inside the same hard total deadline, a hard
  per-address share of that deadline, explicit
  address-family pinning with Node autoselection disabled, hop-by-hop redirect
  validation, a total request deadline, and a 20 MiB
  response limit.
- Direct-document changes create version-specific source reviews targeting the
  existing policy id. Public reads withhold policies with pending or approved
  update reviews until the review is published or rejected. The withholding
  review is staged immediately after a hash mismatch, before document
  extraction, so a corrupt or image-only replacement cannot leave the previous
  record publicly labelled current. Retry exhaustion remains an explicit
  source-health failure requiring manual review rather than later counting as
  successful coverage. Persisted transition sequence numbers distinguish
  repeated byte versions across intervening revisions, while retries of one
  uninterrupted transition remain idempotent. The sequence is retained on the
  source review and, unlike approval retrieval timestamps, is immutable for
  publication ordering. On every run, the canonical policy's current reviewed
  fingerprint remains authoritative over the collector's cached snapshot, so
  an out-of-band editorial re-verification cannot create a false success or
  false baseline-reversion alert.
- Collector-created reviews retain their stable linked development, allowing
  `scripts/collect.ts` to repair a partial review/development write on the next
  run without losing the detection to URL deduplication. Recovery is
  terminal-state-aware: rejected snapshots are skipped and published snapshots
  are rebuilt from the approved record as promoted developments. Approved and
  published direct-document reviews also reconcile failed retry state and
  advance the reviewed snapshot without allowing an older sequence to regress
  a newer one.
- Public data-service reads also withhold unverified policies, unverified
  timeline events, dismissed developments, and unverified agency narrative.
  Policy timeline reads are further limited to introduced, amended, repealed,
  or superseded events linked to a visible register policy. Verified legacy
  announcements and milestones are projected into Developments and deduplicated
  against existing development records.
  Development `relatedPolicyId` values and agency policy associations are
  projected only when their target policy is also public.
  Supersession references are projected only when the successor policy is
  public, preventing a visible record from pointing into withheld canonical
  data.
  Those projections depend on the date they run. On Workers, the pages that
  show verification state and the `/data/*.json` routes render at build time,
  and `open-next.config.ts` drops revalidation, so a record that passes its
  verification interval shows as due for review only after the next deploy.
  Every commit outside `apps/probono/` redeploys, the daily collection PR
  included. `/this-week` is prerendered and rebuilt nightly (`docs/this-week.md`).
  `/coverage` is prerendered,
  and its map reads the selection from the query string after hydration.
  Derived framework artifacts must also pass their own verification gate as
  well as the related policy's gate. Their editorial check must be at least as
  recent as the policy's current verification, and source hashes must match
  whenever both are available.
- `src/lib/source-ingest.ts` and `src/mcp/` own the local controlled editorial
  workflow. Publication writes the canonical record while the active review
  still withholds it, then makes the review terminal as the public transaction
  boundary. Linked-development promotion and freshness metadata are recoverable
  side effects; public reads derive their safe state from the terminal review
  even before those writes are repaired. Every
  approval freshly retrieves the official source and requires its
  fingerprint to match the staged evidence; source replacement requires an
  explicitly reviewed replacement draft. Publication retrieves the source
  again and hash-matches it to the approved evidence immediately before the
  canonical workflow proceeds. An exact canonical revision left by a partial
  publication is detected first, kept out of public projections by its active
  review, and reused on retry only after the approval is still current and a
  fresh source retrieval matches the approved fingerprint. A mismatch leaves
  the review active and the partial record withheld for re-approval.
  When automatic extraction fails for a hash-matched document, a structured
  OCR/manual-transcription approval can provide the reviewed text while
  retaining both source-byte and transcription hashes as provenance.
  MCP approval separately requires the human reviewer's identity. Write
  tools exist only when the local server starts with `POLICAI_MCP_WRITE=1`;
  that is operator configuration, not editorial attribution.
  New policy and timeline approval checks both record ids and official source
  URLs across canonical and active staged content before a review can become
  approved. Editor-supplied JSON passes the same exhaustive canonical
  validators used by CI, including nested date entries, string-only lists,
  required timeline narrative, and strict calendar dates. The only collision
  exemption is a normalized revision match to
  that review's own partial policy or timeline write; re-approval records the
  partial revision hash so publication can update it without permitting
  unrelated overwrites.
  Source identity is centralized in `src/lib/source-url.ts`: extraction,
  collector state, persistence, validation, MCP staging, and publication all
  canonicalize fragments, tracking parameters, query ordering, and trailing
  slashes before storing or comparing a URL. CI rejects non-canonical source
  representations, and `npm run canonicalize:urls` migrates legacy JSON safely.
  Approval also rebases the retained
  development snapshot to that source and evidence, so publication recovery
  cannot reconstruct a stale radar URL. The linked development is rewritten
  from the reviewed record rather than retaining machine-generated factual
  fields. Manually staging a URL already present in the radar retains that
  development snapshot
  so approval or rejection resolves the same public lead. Publication also
  requires the approved verification to remain inside the editorial freshness
  interval; an expired approval must be re-approved before canonical writes.
- Update-review approval stores an editorial revision hash for the target
  policy. Publication uses that hash as an optimistic-concurrency guard and
  refuses to overwrite intervening editorial changes. Full publication updates
  preserve the approved revision timestamp, allowing a retry to recognize its
  own canonical write after a later side effect fails. Audit-only HTTP metadata
  is normalized out of the editorial revision hash while content fingerprints
  and manual OCR/transcription provenance remain part of it.
  Public partial-write withholding uses the same shared policy/timeline
  revision hashes, so later audit-only HTTP metadata cannot expose a record
  before its review reaches the terminal published state.

## Change strategy

Trust-related changes are migrated compatibly where practical. Public API fields
remain stable while richer verification and collection-health fields are added.
Legacy fields are removed only through an explicit versioned migration.
