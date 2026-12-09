# Semantic Chunking & Clause Retrieval Reference

Owner document for Policai's licence-tiered semantic chunking pipeline (`src/lib/chunks/`, `scripts/build-chunks.ts`, `scripts/publish-chunks.ts`).

## Architectural Invariants

1. **Worker bundle isolation:** Raw chunk payloads and embedding vectors never enter `.open-next/bundled-files.txt`. `scripts/bundle-data.mjs` explicitly excludes `data/chunks/**`; Git stores only the lightweight outline manifest (`data/chunks-manifest.json`), section diffs (`data/chunk-diffs.json`), and maintainer-approved reuse overrides (`data/chunk-reuse-overrides.json`).
2. **Licence-tiered reproduction (`src/lib/chunks/licence.ts`):**
   - `verbatim_full` is permitted only for `CC-BY-4.0`, `CC-BY-3.0-AU`, `CC-BY-4.0-AU`, `CC-BY-3.0` (excluding all `-NC` and `-ND` licences) or an explicit maintainer-approved entry in `data/chunk-reuse-overrides.json`.
   - Every other source (`all_rights_reserved`, `NC`/`ND`, unlisted `custom`, `not_stated`, `refused`, or unmapped host) defaults to `pinpoint_excerpt`. Public bundles strip `text` and bound `excerpt` to `<= 300` characters while private Argus caches retain full text solely for vector indexing.
   - `npm run validate:data` enforces these bounds via `src/lib/validate/chunks.ts` and fails if any `verbatim_full` entry lacks reuse authority.
3. **Deterministic structure-aware chunking (`src/lib/chunks/structured-extract.ts`, `src/lib/chunks/chunker.ts`):**
   - HTML (`cheerio`), Markdown, DOCX (`word/document.xml`), and PDF (`pdfjs-dist` worker thread with line font-size detection) extract heading hierarchies, anchors, page ranges, lists, and tables.
   - Chunks target `420` tokens (cap `620` tokens) along structural legal boundaries, carry deterministic SHA-256 `chunkHash` values, Australian legal `locator` strings, heuristic `clauseKind` classifications, and contextual embedding headers (`[JURISDICTION | Title | Legal Force | Heading Path | Locator]`).
4. **Embedding space alignment (`src/lib/chunks/embeddings.ts`):**
   - Standard model: `BAAI/bge-m3` (`1024` dimensions, `8192`-token context) so Cloudflare Workers AI (`@cf/baai/bge-m3`) query embeddings match offline Argus chunk embeddings.
   - `npm run publish:chunks -- --calibrate-embeddings` verifies cosine parity `>= 0.995` before publishing Ollama-generated vectors; if quantization drift falls below threshold, generate vectors with `--embed-workers-ai`.
5. **Section-level drift diffs (`src/lib/chunks/diff.ts`):**
   - When a policy's verified `sourceContentHash` changes, `diffChunkBundles` matches unchanged chunks by `chunkHash` and modified clauses by exact `locator` or heading-scoped Jaccard similarity (`>= 0.55`), emitting bounded `added`, `removed`, and `modified` summaries into `data/chunk-diffs.json`.

## Public Surfaces & Runtime Retrieval

1. **Hybrid edge search (`src/lib/chunks/search.ts`):**
   - When Cloudflare bindings (`AI`, `VECTORIZE_CHUNKS`, `CORPUS_R2`) are attached, `searchPolicyClauses` embeds the query with `@cf/baai/bge-m3`, queries Vectorize top-40 candidates, loads public R2 bundles (`chunks/v1/<policyId>.json`), and fuses vector + lexical BM25 ranks with Reciprocal Rank Fusion (`k = 60`).
   - When bindings are absent (local dev or prior to provisioning R2/Vectorize), it falls back seamlessly to lexical scoring over cached/synthesized verified register bundles.
   - Public visibility is enforced unconditionally against `getPolicies()` (withheld/trashed records never appear), with a per-policy diversity cap of 3 chunks when `policyId` is omitted.
2. **Public APIs and agent discovery:**
   - `GET /api/search/clauses` — faceted clause search (`q`, `jurisdiction`, `type`, `legalForce`, `clauseKind`, `policyId`, `policyIds` comma-separated up to 120 IDs for `/rule-finder` perimeter scoping, `limit` and `offset` pagination).
   - `GET /api/policies/{id}/chunks?format=json|jsonl|md` — licence-sanitized chunk bundle for one public instrument.
   - `GET /api/chunks/manifest` — public outline manifest filtered to visible register policies.
   - `GET /llms.txt` — static agent-discovery manifest documenting all public RAG endpoints.
   - WebMCP tool `search_clauses` (`src/components/webmcp-tools.tsx`, 6th read-only browser tool).
3. **Editorial-Index UI:**
   - `/search` (`src/app/search/page.tsx`, `src/components/clause-search.tsx`) — dedicated clause search view under `Register` with jurisdiction/legal-force/clause-kind/type facets, starter queries, AGLC4 citation copy buttons, and licence badges. `q`, `jurisdiction`, `type`, `legalForce` and `clauseKind` are URL-backed; a filter-only URL (no `q`) stages the facets, focuses the search input and shows a "search with the selected filters" prompt because `GET /api/search/clauses` requires `q`. Filter changes sync to the URL with `replaceState` (Next.js history state preserved, empty params omitted), and Back/Forward re-syncs query and facets from the URL — unknown enum values are ignored — aborting the in-flight fetch and clearing results when the target URL carries no query.
   - `/policies/[id]` (`Clauses & sections` tab in `policy-detail-tabs.tsx`) — interactive jump-linked section outline with `#chunk-<anchorSlug>` deep linking, per-clause copy buttons for the canonical deep-link URL (`https://policai.org/policies/<id>#chunk-<anchorSlug>`, `Copy link to <locator>`) and the AGLC4 pinpoint citation, and `JSON` / `JSONL` / `Markdown` export links. A `#chunk-` deep link (from `/rule-finder`, `/search` or a shared URL) switches to the Clauses tab, highlights the targeted clause, briefly flashes it (`.clause-arrival-flash`, disabled under `prefers-reduced-motion: reduce`) before settling into the persistent accent, and moves keyboard focus onto it (`tabindex="-1"` on each clause item), scrolling with `behavior: 'auto'` when `prefers-reduced-motion: reduce` is set. Focus/scroll activation is deferred until the target clause element is in the DOM and runs exactly once per anchor, re-running when a `hashchange` navigates to a different `#chunk-` anchor: for records whose chunks hydrate asynchronously from `/api/policies/{id}/chunks` (no `source_document` bundle in the static build), the deep link waits for `hydratedBundle` instead of landing at the top of the Clauses tab. A `#chunk-` anchor whose percent-encoding cannot be decoded (for example a truncated `#chunk-100%`) is ignored — the page stays on its current tab and later valid anchors still activate.
4. **Policai Audit integration (`apps/audit`):**
   - `npm run stage:obligations` (`scripts/stage-obligations-from-chunks.ts`) extracts candidate non-court obligations via local loopback Ollama (`inkling-2-mini:latest`) strictly as `pending_review` rows in `data/obligations.json` (never auto-verified).
   - `/data/audit-catalog.json` includes optional `chunkDiffs` filtered to public policies whose `sourceContentHash` matches the diff's `newSourceHash`.
   - `apps/audit/db/migrations/0005_clause_drift_diffs.sql` adds `drift_events.diff_summary_json JSONB` (queries gracefully handle Postgres `42703` until applied), rendered in `DriftPanel.tsx` and `ObligationDrawer.tsx` as Added / Modified / Removed section diffs above `Acknowledge & re-attest`.

## Commands

```bash
npm run build:chunks -- --policy=<id> [--from-register] [--embed-ollama] [--dry-run]
npm run build:chunks -- --all [--limit=20] [--embed-ollama]
npm run publish:chunks -- --dry-run
npm run publish:chunks -- --calibrate-embeddings
npm run stage:obligations -- --dry-run
npm run eval:clauses
```

## Edge Vector Bindings

`wrangler.jsonc` binds `CORPUS_R2` (`policai-corpus`, Oceania R2), `VECTORIZE_CHUNKS` (`policai-chunks`, 1024-dim cosine with string metadata indexes on `jurisdiction`, `policyType`, `legalForce`, `clauseKind`, and `policyId`), and `AI` (`@cf/baai/bge-m3`). Vectorize vector IDs use a 48-byte SHA-256 digest of `chunk.id` (staying within Vectorize's 64-byte ID limit) while storing the canonical `chunkId` in vector metadata for lookup against R2 bundles.
