# Documentation

This directory holds the project-facing documentation that should stay in sync with the codebase.

## Available Docs

- [Collector operations guide](./collector.md) — how the daily collector works, running it locally, the host wrapper, reviewing detections into the register, and adding sources.
- [Public API and MCP](./api.md) — public endpoints, filters, response formats, and read-only MCP tools.
- [Architecture](./architecture.md) — system boundaries, data ownership, and non-negotiable invariants.
- [Architecture and codebase reference](./architecture-reference.md) — tech stack, project structure, data model and flow, domain types, themes, editing data, environment variables, and code conventions.
- [UI and design tokens reference](./ui-reference.md) — shared design tokens, unused-token checks, header collection strip, client boundary, theme init, `/coverage` map, and `/policies/[id]` related instruments.
- [Articles, figures, and images reference](./articles-reference.md) — `data/articles/` frontmatter and validation, YAML figure blocks, register charts, Creative Commons image rules, and `add:article-image`.
- [Information trust model](./trust-model.md) — verification tiers, source rules, date policy, and publication gates.
- [Editorial policy](./editorial-policy.md) — voice, formats, citations, standard notices, images, and corrections for written pieces in `data/articles/`.
- [Hosting](./hosting-argus.md) — all three sites on Cloudflare Workers (`policai.org`, `a2j.policai.org`, `audit.policai.org`) and the Pro Bono deploy path on Argus; the operational runbook is private.
- [Amalgamation record](./amalgamation.md) — how Pro Bono Radar was imported and cut over (completed 23 September 2026).
- [Collector hosting](./collector-argus.md) — where scheduled collection runs; retrieval and classification behaviour is in collector.md.
- [Authoritative refactor tracker](./refactor-authoritative-policai.md) — baseline findings, workstreams, and completion gates.
- [Citing a record](./citations.md) — the suggested citation on `/policies/[id]`: its patterns per policy type, what is approximate, and how to check it.
- [This week](./this-week.md) — how `/this-week` picks its window and items on both sites.
- [Research interface](./research-interface.md) — register and A2J interface architecture and their shared boundaries.
- [Design direction](./design-direction.md) and [editorial index](./ui-editorial-index.md) — current editorial visual identity, typography, and design constraints.
- [Re-confirm sweep, 26 Nov 2026](./reports/2026-11-26-reconfirm-sweep/README.md) — why most January 2027 records could not be batched, and the review plan to sign them before 4 January.
- [WebMCP reference note](./research/webmcp.md) — live browser WebMCP surface (6 Policai tools including `search_clauses`, and A2J first-contact tool) and safety constraints.
- [Semantic chunking and clause retrieval reference](./chunks-reference.md) — licence-tiered chunking pipeline, `/search`, `/api/search/clauses`, `/api/policies/{id}/chunks`, `/llms.txt`, retrieval evals, and Audit clause drift diffs.

## Historical and Archived Design Docs

Kept for historical reference; do not treat these as active specs:

- [UI review (23 Sep 2026)](./2026-09-23-ui-review.md) — point-in-time visual audit prior to the editorial-index overhaul.
- [Recommendations (22 Sep 2026)](./recommendations-2026-09-22.md) — archived product and editorial recommendations snapshot.
- [UI redesign concept 01](./design/policai-ui-redesign-concept-01.md) — superseded early concept mockups replaced by the shipped editorial-index system.
- [Network relationship explorer concept](./design/policai-network-concept-02.md) — retired design for the old `/network` force graph, replaced by the coverage map (#302).
- [Policai Audit UI/UX review (12 Aug 2026)](./design/audit/2026-08-12-ui-ux.md) — historical pre-v2 design review notes for `apps/audit`.

## Canonical Sources

- Root overview and local setup live in [`README.md`](../README.md).
- Agent and repo workflow guidance live in [`AGENTS.md`](../AGENTS.md). Do not add parallel agent files such as `CLAUDE.md`; keep this guidance consolidated.
- Child application agent guides live in [`apps/probono/AGENTS.md`](../apps/probono/AGENTS.md) and [`apps/audit/AGENTS.md`](../apps/audit/AGENTS.md).
- Court instrument and requirement domain glossary lives in [`CONTEXT.md`](../CONTEXT.md).
- Script-specific entrypoints are summarised in [`scripts/README.md`](../scripts/README.md).

## Documentation Standard

Keep docs HADS-aligned:

- **Honest:** describe the code that exists now; call out legacy names instead of pretending they are current.
- **Actionable:** include exact commands, paths, environment variables, and verification steps.
- **Durable:** avoid vendor/model claims that drift quickly unless the code depends on them.
- **Specific:** prefer concrete project paths and behaviours over generic advice.

## Cleanup Rule

Prefer extending the existing docs above instead of adding more root-level `.md` files for the same topic. If a document is only relevant to one subsystem, keep it under `docs/`.
