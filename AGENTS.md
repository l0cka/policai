# AGENTS.md - Policai Codebase Guide

## Repository boundaries and hosting

This repository contains three independent applications. This file covers the root Policai application (`policai.org`). Pro Bono Radar / Policai A2J lives in `apps/probono` (`a2j.policai.org`); read [apps/probono/AGENTS.md](./apps/probono/AGENTS.md) before working there. Policai Audit lives in `apps/audit` (`audit.policai.org`); read [apps/audit/AGENTS.md](./apps/audit/AGENTS.md) before working there. All child packages keep separate manifests and lockfiles; do not install them as root npm workspaces.

- **Data isolation:** Policai's canonical data is Git-backed JSON (`public/data/`, `data/`). Pro Bono Radar uses PostgreSQL on Argus, and Policai Audit uses Neon Postgres (Sydney, `ap-southeast-2`) via Cloudflare Hyperdrive (`HYPERDRIVE_AUDIT`) plus Stripe and Postmark (migrations `0001`–`0004`); databases, credentials, and backups must never enter Git. The three applications keep separate publication rules, processes, and deployment authority.
- **Git is the database:** [policai.org](https://policai.org) runs on the Cloudflare Worker `policai` (no runtime database, no auth, no admin dashboard). At build time `scripts/bundle-data.mjs` writes `data/` and `public/data/` to `.open-next/bundled-files.txt`, which `worker.mjs` imports as a Wrangler `Text` module.
- **A push to `main` deploys:** Cloudflare Workers Builds redeploys `policai` (any push changing root files outside `apps/probono/` and `apps/audit/`), `a2j` (`apps/probono/dashboard`), and `policai-audit` (`apps/audit`), and the Argus host dispatcher rebuilds the Pro Bono worker image for code changes under `apps/probono/` outside `dashboard/` ("Lane routing" in [docs/hosting-argus.md](./docs/hosting-argus.md)). PR CI runs root checks, conditional Pro Bono dashboard/worker jobs, and the `Audit app` job (`apps/audit/` or `design/tokens.css` changes). Keep production runtimes independent. Run root `npm run check` and affected child checks before handing off a cross-app change.

## Safety invariants and approval gates

- **Register and editorial gates:** `data/policies.json` changes only through explicit editorial approval (human or MCP-assisted); the collector never writes it (`ops/collector/policai-collect.sh` fails if it changes). `validate:data` fails any PR that changes what readers see of a published policy, timeline event or development unless a passkey-signed decision covers it (`src/lib/signed-record-changes.ts`). Every policy needs a verified official `sourceUrl`, 1–5 themes from `src/lib/themes.ts`, and accurate dates (never invent precision). Mark replaced instruments `superseded` (+ `supersededBy`) and dead consultations `closed`; never delete history.
- **Collector identity:** Always `Policai/1.0 (+policai.org)` on every retrieval path (`src/lib/pipeline/identity.ts`, through one `HostGate`). Refusal of that identity is a block we respect (move source to manual tracking); no source carries an identity exception without Daniel's approval. Retired cloud classifier env vars (`USE_CLAUDE_CLASSIFIER`, `CLASSIFIER_BASE_URL`, `CLASSIFIER_API_KEY`) make the host wrapper refuse to run.
- **Shared design tokens:** Edit `design/tokens.css` only, then run `node scripts/sync-design-tokens.mjs`; never edit `src/app/design-tokens.css`, `apps/probono/dashboard/app/design-tokens.css`, or `apps/audit/src/app/design-tokens.css`.
- **Client-boundary rule:** A server module (without `'use client'`) imports only components from a `'use client'` module; put shared values in a plain module (`src/app/client-boundary.test.ts`; prevents React #418 in `<head>`).
- **Articles and images:** Frontmatter is YAML-only (`parseFrontmatter`); every body link appears in `cites` or `sources`; allowed Creative Commons licences only (no NC/ND, no Unsplash/Pexels); never delete, re-date, or revert a published or withdrawn piece.
- **Approval gates:** Identity exceptions, editorial policy changes, theme vocabulary changes, deployments, and merges require maintainer approval (`l0cka`).

## Commands

Run `npm run check` before handing off or committing.

```bash
npm run dev                  # dev server on http://localhost:3000
npm run build                # Next.js production build
npm run build:cloudflare     # OpenNext Cloudflare Worker build + bundle-data + static-pages
npm run lint                 # ESLint (flat config)
npm run typecheck            # tsc --noEmit
npm run test                 # Vitest (+ Testing Library)
npm run validate:data        # structural, theme, citation, article and signature validation
npm run check:freshness      # overdue-review ratchet (data/freshness-budget.json)
npm run check:unused         # knip: fails on unused files, exports and dependencies (knip.json)
npm run check                # lint + typecheck + check:unused + test + validate:data + build
npm run collect              # one collection pass (-- --dry-run, -- --source=<id>)
npm run audit:sources        # live audit of automatic watch sources
npm run audit:register       # compare curated source fingerprints
npm run mcp                  # local MCP source-ingest server (read-only unless POLICAI_MCP_WRITE=1)
npm run signal:reviews       # pending cards reprint; product Signal path is HTTPS /api/signal/reviews
npm run add:article-image -- <url> <slug> # download & re-encode CC lead image (pass --replace to overwrite)
node scripts/sync-design-tokens.mjs       # sync design/tokens.css to all three apps
```

## Pull requests and review

Every PR into `main` is opened by `l0cka-bot`, reviewed by the maintainer (`l0cka`), and merges by itself once the maintainer approves it and CI is green (ruleset "require-approval", no bypass). GitHub never lets an author approve their own PR, so never open a PR as the maintainer's account.

- **Opening a PR:** Push the branch, then dispatch `.github/workflows/open-pr.yml` on `main` with inputs `head` (the branch), `title`, `body`, and optionally `draft` and `hold` (GitHub MCP `actions_run_trigger` with `run_workflow`, or `gh workflow run open-pr.yml -f head=... -f title=... -f body=...`). It opens the PR as `l0cka-bot`, assigns the maintainer and requests review; re-dispatching updates title and body. Find the PR by head branch and subscribe. Never call `create_pull_request` or `gh pr create`.
- **Bot token and fallback:** Both bot workflows require Actions secret `POLICAI_BOT_TOKEN` (an `l0cka-bot` fine-grained token for `l0cka/policai` with Contents read and Pull requests read/write). If missing, `open-pr.yml` fails at "Check for the bot token" and `bot-pr.yml` fails with `POLICAI_BOT_TOKEN is not set`; only the maintainer can add it — say so instead of opening a PR another way. Collector and Signal use `l0cka-bot` tokens; `.github/workflows/bot-pr.yml` closes any PR still opened as `l0cka` and reopens it under `l0cka-bot` with a "Moved to #N" comment.
- **Auto-merge and labels:** `.github/workflows/auto-merge.yml` arms squash auto-merge on every non-draft `l0cka-bot` PR without the `hold` label. A collection PR (`automation/collection-*`) stays disarmed if it touches anything beyond the collector's four output files (re-checked on every push). A push after approval dismisses the approval. Use `hold` on a PR gated on a date or event, and `draft` when not ready.
- **Review handling:** A Claude routine reviews every non-draft PR once per head commit (and PRs merged in the last day), posting `COMMENT` reviews with blockers only (`<!-- claude-pr-review: <head sha> -->`, or a "Post-merge review" issue on merged PRs). Fix every blocker it names in one push; its "No blockers" review needs no reply. For any human/review thread, fix blockers, fix cheap non-blocking notes once or reply with the reason and resolve. Never push only for an already-handled note; batch fixes into one push. Never post an approving review and never merge a PR yourself.

## Load the reference you need

Keep docs HADS-aligned (see [docs/README.md](./docs/README.md)). Load the relevant reference before editing a subsystem:

| Topic | Reference |
| --- | --- |
| Tech stack, project tree, data model & flow, domain types, themes, editing data, env vars, code conventions | [docs/architecture-reference.md](./docs/architecture-reference.md) |
| Shared design tokens, unused-token test, header collection strip, client boundary, theme init, `/coverage` map, `/policies/[id]` related instruments | [docs/ui-reference.md](./docs/ui-reference.md) |
| `data/articles/` frontmatter & validation, YAML figure blocks, register charts, Creative Commons image rules, `add:article-image` | [docs/articles-reference.md](./docs/articles-reference.md) |
| Architectural boundaries, data ownership, atomic/locked I/O, data overlay, Workers bundling | [docs/architecture.md](./docs/architecture.md) |
| Trust tiers, 90-day freshness, batch reconfirmation, source/date/summary rules, publication gates | [docs/trust-model.md](./docs/trust-model.md) |
| Editorial voice, article formats, figure/image editorial limits, citations, notices, corrections/withdrawals | [docs/editorial-policy.md](./docs/editorial-policy.md) |
| Daily collector operations, politeness (`HostGate`), Signal, review workflow, adding sources | [docs/collector.md](./docs/collector.md) |
| Where scheduled collection runs, and how to switch it | [docs/collector-argus.md](./docs/collector-argus.md) |
| Cloudflare Workers (`policai`, `a2j`, `policai-audit`), Worker secrets, Argus dispatcher lane routing & recovery | [docs/hosting-argus.md](./docs/hosting-argus.md) |
| Public read API endpoints, filters, response formats, MCP tools | [docs/api.md](./docs/api.md) |
| Suggested citation patterns on `/policies/[id]` | [docs/citations.md](./docs/citations.md) |
| `/this-week` window and item selection on both sites | [docs/this-week.md](./docs/this-week.md) |
| Register & A2J research interface architecture and browser checks | [docs/research-interface.md](./docs/research-interface.md) |
| Visual identity, typography, and editorial-index design constraints | [docs/design-direction.md](./docs/design-direction.md), [docs/ui-editorial-index.md](./docs/ui-editorial-index.md) |
| Pro Bono Radar amalgamation and cutover record | [docs/amalgamation.md](./docs/amalgamation.md) |
| Docs index and HADS documentation standard | [docs/README.md](./docs/README.md) |
| Pro Bono Radar (`apps/probono/`) child app instructions | [apps/probono/AGENTS.md](./apps/probono/AGENTS.md) |
| Policai Audit (`apps/audit/`) child app instructions | [apps/audit/AGENTS.md](./apps/audit/AGENTS.md) |
| Court instrument and requirement domain glossary | [CONTEXT.md](./CONTEXT.md) |

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
