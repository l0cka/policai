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

## Commands

Run inside `apps/audit/`:

```bash
npm run dev               # dev server on http://localhost:3010
npm run typecheck         # tsc --noEmit
npm run test              # Vitest unit & contract tests
npm run build             # Next.js production build
npm run build:cloudflare  # OpenNext Cloudflare Worker build
```
