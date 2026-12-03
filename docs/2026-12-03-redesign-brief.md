# Redesign round brief (2026-12-03)

## Goal

Make all three sites (policai.org, a2j.policai.org, audit.policai.org) match the app direction Daniel chose from the prototype canvas: sidebar shell, neutral surfaces, one green accent, Inter, dense single-line rows, a preview or properties column. The first pass on root Policai only restyled the old page structure; this round rebuilds the page layouts.

Out of scope: data, APIs, collectors, the Pro Bono worker, database schema, auth and billing logic in Audit, deployment, merging.

Prototype source of truth: `/tmp/claude-1000/-home-l0cka-Work-Argus-src-policai/26ebe590-b9fd-4733-9ac4-ef11a9155ff5/scratchpad/redesign/project/` (`Main.dc.html` rows and bar, `Daylight.dc.html` preview column, `Record.dc.html` record page). Direction doc: `docs/design-direction.md`.

## Pre-flight checklist

1. `npm ci` in each lane worktree and in `apps/probono/dashboard` and `apps/audit` (network to the npm registry).
2. `npm install --save-exact @fontsource-variable/inter` in `apps/probono/dashboard` and `apps/audit` (new dependency in two lockfiles).
3. `systemd-run --user --unit=sandbox-<name>` previews on loopback: 8894 (root, coordinator), 8895 (root pages), 8897 (A2J), 8898 (Audit).
4. `bot-git commit` and `bot-git push` to `redesign/app-shell`, coordinator only.
5. No Docker, no database start, no deploy. A lane that cannot render a page without a database reports it NOT-RENDERED.

## Shared context

- Base branch for every lane: `redesign/app-shell` after the foundation commit. Lane worktrees: `~/Work/Argus/src/policai-wt/<lane>`, branch `redesign/<lane>`.
- Nobody but the coordinator edits: `design/tokens.css`, the three `design-tokens.css` copies, `scripts/sync-design-tokens.mjs`, `docs/design-direction.md`, `docs/ui-reference.md`, root `package.json` and lockfile, `.github/`.
- A lane that needs a shared token added stops and reports the name and value.
- Tokens after foundation (exact names): `--chrome` (sidebar and page ground), `--background` (content panel), `--card`, `--popover`, `--primary`, `--muted`, `--muted-foreground`, `--border`, `--row-hover`, `--rule-hair`, `--rule`, `--rule-heavy`, `--font-sans` (Inter through `--font-inter`), `--font-display` (same as sans), `--font-reading` (Georgia, long-form body only).
- Rules from the direction doc: no uppercase or tracked mono labels, sentence case, weights 600/500/400, hairline borders, 32 to 36px controls with `44px` minimum on touch (`pointer-coarse`), no gradients, no eyebrow labels, no decorative rules, both themes.
- Repo rules: no code comments and no docstrings; move a comment's content to docs when editing its block. Australian spelling. No new UI framework.
- Acceptance bar for every lane: package typecheck, tests and production build pass; every changed page screenshotted at 1440x900 and 390x844 in light and dark; no console errors, failed requests or horizontal overflow; axe WCAG 2 A/AA clean at both widths. Reuse `~/Reports/2026-12-03-policai-redesign/sweep.mjs` as the pattern. Evidence goes to `~/Reports/2026-12-03-policai-redesign/<lane>/`.
- Lanes do not commit, push, open PRs or touch another lane's paths. Each reports changed files, check output, screenshot paths and anything NOT-RENDERED.
- Model for every lane: Opus 5.5.

## Lanes

### 0. Foundation (coordinator, runs first)

Move the new palette, font roles and heading sizes from the `:root` override in `src/app/globals.css` into `design/tokens.css`, sync the three copies, delete the override, and update `docs/ui-reference.md`. Gate: root lint, typecheck, tests, build. A2J and Audit will look half-converted until their lanes land, so nothing merges before all lanes are in.

### 1. Root register home and record page (coordinator)

- Files: `src/app/page.tsx`, `src/components/policy-browser.tsx`, `policy-table.tsx`, `policy-preview.tsx`, `policy-indicators.tsx`, `analysis-hero*.tsx`, `src/lib/analysis-hero*.ts`, `src/app/policies/[id]/**`, `src/components/layout/**`, `src/app/layout.tsx`, `src/app/globals.css`, their tests, `docs/ui-editorial-index.md`, `docs/research-interface.md`.
- Objective: slim page bar (title, count, search, filters, sort), single-line 44px rows (status dot, title with agency, type, jurisdiction, date, source link), preview column flush right; record page with a breadcrumb and action bar, reading column and a properties column.
- Test: `npm run lint && npm run typecheck && npm run check:unused && npx vitest run src/components src/app && npm run build`.

### 2. Root secondary pages

- Files: `src/components/layout/PageIntro.tsx`, `courts-browser.tsx`, `courts-analysis.tsx`, `court-requirements-list.tsx`, `developments-browser.tsx`, `timeline-browser.tsx`, `legislative-entry.tsx`, `src/components/legislation/**`, `rule-finder.tsx`, `follow-control.tsx`, `analysis.tsx`, `analysis-type-filter.tsx`, `filter-bar.tsx`, `coverage-map.tsx`, `upcoming-deadlines-rail.tsx`, `src/app/{courts,developments,timeline,legislation,this-week,analysis,coverage,status,methodology,rule-finder,following,approve}/**`, their tests.
- Must not touch: `src/app/globals.css`, `src/app/layout.tsx`, `src/components/layout/Header.tsx`, lane 1 files. Tailwind utilities only; a needed global rule is reported, not added.
- Must read first: `docs/design-direction.md`, `docs/ui-reference.md` (coverage section pins), `src/app/coverage/coverage-css.test.ts`, the prototype files.
- Objective: every page opens with the same slim page bar as the register, lists use dense single-line or two-line rows, stat blocks and boxed filter panels become inline counts and compact controls, no page keeps the old intro-plus-rule structure.
- Test: `npm run lint && npm run typecheck && npm run check:unused && npx vitest run src && npm run build`.
- Forced states: `/courts` with one group expanded, `/developments` on the Unconfirmed tab, `/coverage?theme=generative-ai&j=federal` (drill-down row visible), `/rule-finder` on question 2, `/following` empty state.

### 3. Policai A2J dashboard

- Files: `apps/probono/dashboard/**` except `app/design-tokens.css`.
- Must read first: `apps/probono/AGENTS.md`, `apps/probono/dashboard/design-qa.md`, `EDITORIAL.md`, `app/globals.css`, `app/layout.tsx`, `app/nav.tsx`, `docs/research-interface.md`, `.claude/skills/verify/features/this-week.md` (the editorial fixture on 8896).
- Objective: the same shell (sidebar from 1024px, slim bar below), Inter through `next/font/local` with `--font-inter`, radar feed as dense rows, A2J stream colours (`--s-*`) kept as data colours only, the Policai link back to the register in the sidebar.
- Test: in `apps/probono/dashboard`: `npm run typecheck && npm test && npm run build`.
- Forced states: radar with a stream filter applied, `/this-week`, `/deadlines`, `/sector`. First task: prove a database-free render path (the fixture); anything that needs live Postgres is reported NOT-RENDERED.

### 4. Policai Audit

- Files: `apps/audit/**` except `src/app/design-tokens.css`, `db/**`, `wrangler.jsonc`, `worker.mjs`, `src/lib/{auth,session,api,errors}.ts`.
- Must read first: `apps/audit/AGENTS.md`, `src/app/globals.css`, `src/app/layout.tsx`, every `page.tsx`.
- Objective: marketing pages (`/`, `/demo`, `/pack`, `/login`) in the new type and palette; workspace pages (`/workspaces`, `/workspaces/[assessmentId]`) in the sidebar shell with dense tracker rows. Legal-advice boundary copy is unchanged.
- Test: in `apps/audit`: `npm run typecheck && npm test && npm run build`.
- Forced states: `/`, `/demo`, `/pack`, `/login` render without a database. Workspace pages need a session and Postgres; first task is to find an existing fixture or test render, otherwise report them NOT-RENDERED with component-test coverage instead.

## Merge order

Foundation, then lanes 1 to 4 into `redesign/app-shell` in any order (their file sets are disjoint; foundation is the only dependency). One PR, #854, because the shared tokens change all three sites at once.

## Green gate

Before each lane merges into the branch: its test command, its build, and the coordinator opens every screenshot and reads the diff. Before the PR goes back to review: root `npm run check`, both child builds, `npm run build:cloudflare` at root, and the sweep script across all three previews.

## Needs the user

1. One PR for all three sites. Approving it deploys policai.org, a2j.policai.org (dashboard only) and audit.policai.org together.
2. The register home loses the analysis carousel. The latest piece becomes one line in the overview column; the carousel component is deleted.
3. Theme default: follow the system setting, or force dark for first-time visitors.
4. Audit marketing pages: restyle only, or also restructure the landing page.
