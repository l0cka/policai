# Policai Audit — child application rules

These rules apply to `apps/audit/**`. Root engineering and documentation conventions still apply, while root Policai static-JSON runtime assumptions do not.

## Independent boundaries

- `apps/audit` is an independent Next.js package deployed to `audit.policai.org` on Cloudflare Workers via OpenNext, with its own `package.json`, `package-lock.json`, `tsconfig.json`, and `wrangler.jsonc`. Never merge its dependencies into the root manifest or declare npm workspaces.
- Policai Audit is PostgreSQL-backed (separate Neon PostgreSQL 18 project in AWS Sydney `ap-southeast-2`, connected via Cloudflare Hyperdrive `HYPERDRIVE_AUDIT`). `db/migrations/` holds versioned SQL migrations only; live data, backups, Stripe keys, Postmark tokens, and session signing secrets never enter Git.
- Public policy truth flows one-way from `https://policai.org/data/audit-catalog.json` (verified, SHA-256-fingerprinted snapshots). Policai Audit never mutates canonical `policai.org` Git records.

## Shared design tokens

- `src/app/design-tokens.css` is a generated copy of repository `design/tokens.css`. Never edit it directly; edit `design/tokens.css` and run `node scripts/sync-design-tokens.mjs` from the repo root.

## Legal-advice boundary

- Policai Audit is audit-readiness and source-evidence infrastructure, never legal advice. Never compute automated "Compliant / Non-Compliant" legal determinations; statuses record human-owned internal readiness (`not_assessed`, `evidence_recorded`, `gap_identified`, `not_applicable_documented`, `drift_review_required`) bound to verbatim source quotes, pinpoints, and SHA-256 `contentHash` values.

## Auth, tenancy, invariants, and drift engine

- Every workspace query and mutation MUST scope strictly by `org_id` derived from the server-side session (`src/lib/auth.ts`, `src/lib/session.ts`) and enforce RBAC (`viewer < contributor < auditor < owner`). Never trust a client-supplied `org_id`.
- **Archived assessments are read-only:** Mutating responses or drift acknowledgements on an archived assessment throws `ConflictError` (HTTP 409) until an auditor or owner reactivates it (`src/lib/archived-assessments.test.ts`).
- **Typed API error handling:** Route handlers funnel errors through `errorResponse()` in `src/lib/api.ts`, which maps `AuthError` (401/403), `ValidationError` (400), and `ConflictError` (409) from `src/lib/errors.ts` and `src/lib/auth.ts` to client-safe JSON messages while logging unexpected failures and returning a generic 500.
- **Rate limits (`wrangler.jsonc`):** `RATE_LIMIT_AUDIT_API` (60/min), `RATE_LIMIT_CHECKOUT` (15/min), and `RATE_LIMIT_AUTH` (10/min).
- **Migrations (`db/migrations/`):** `0001_init.sql` (core tables), `0002_auth_and_invites.sql` (magic-link tokens & team invites), `0003_drift_alerts.sql` (alert channels & drift deduplication index), `0004_enterprise_tracker.sql` (`control_ref`, `priority`, `remediation_plan`, and 4 tracker/audit-trail indexes), `0005_clause_drift_diffs.sql` (`drift_events.diff_summary_json JSONB` for section-level Added/Modified/Removed clause diffs; queries handle Postgres `42703` until applied), `0006_document_reviews.sql` (`org_custom_rules`, `document_reviews`, and `document_review_findings` for clause-grounded document review; read queries handle Postgres `42P01` until applied), and `0007_ai_systems.sql` (`ai_systems`, `ai_system_obligations`, `ai_system_reviews` for the AI System & Vendor Inventory plus `.pdf` support on `document_reviews.source_format`; read queries handle Postgres `42P01` until applied).
- **Private semantic search & PDF review (`wrangler.jsonc`):** `reviews/route.ts` extracts `.pdf`, `.docx`, `.md`, and `.txt` inside the Worker and runs semantic clause matching exclusively through in-account Cloudflare bindings (`AI` `@cf/baai/bge-m3`, `VECTORIZE_CHUNKS` `policai-chunks`, `CORPUS_R2` `policai-corpus`) with lexical fallback — zero outbound HTTP calls carrying customer text.
- **Drift engine:** `worker.mjs` wraps `.open-next/worker.js` and invokes `POST /api/internal/drift-sync` with `X-Policai-Drift-Secret` at 00:30 Sydney time to diff `https://policai.org/data/audit-catalog.json` against pinned `obligation_responses`, log `drift_events`, and send Postmark + HTTPS Slack/Teams Change-Impact Digests.

## Routes and APIs

- **App Router pages:** `/`, `/demo`, `/pricing`, `/pack`, `/pack/sample`, `/packs/[token]`, `/login`, `/workspaces`, `/workspaces/[assessmentId]`.
- **Auth, checkout & billing APIs:** `/api/auth/{request-link,verify,logout}`, `/api/checkout/pack`, `/api/packs/[token]`, `/api/billing/{checkout,portal}`, `/api/webhooks/stripe`, `/api/internal/drift-sync`.
- **Workspace APIs:** `/api/workspaces/{alerts,team,assessments,rules}`, `/api/workspaces/rules/[ruleId]`, `/api/workspaces/assessments/[assessmentId]`, and `/api/workspaces/assessments/[assessmentId]/{export,responses/[responseId],responses/bulk,responses/[responseId]/history,drift/[driftEventId]/acknowledge,reviews,reviews/[reviewId]/findings/[findingId],systems,systems/[systemId]}`.

## Commands

Run inside `apps/audit/`:

```bash
npm run dev                 # dev server on http://localhost:3010
npm run start               # production server on http://localhost:3010
npm run typecheck           # tsc --noEmit
npm run test                # Vitest unit & contract tests
npm run build               # Next.js production build
npm run build:cloudflare    # OpenNext Cloudflare Worker build
npm run preview:cloudflare  # Cloudflare Worker build + local preview
```
