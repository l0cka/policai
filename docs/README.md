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
- [Hosting](./hosting-argus.md) — both sites on Cloudflare Workers, and the Pro Bono deploy path on Argus; the operational runbook is private.
- [Amalgamation record](./amalgamation.md) — how Pro Bono Radar was imported and cut over (completed 23 September 2026).
- [Collector hosting](./collector-argus.md) — where scheduled collection runs; retrieval and classification behaviour is in collector.md.
- [Authoritative refactor tracker](./refactor-authoritative-policai.md) — baseline findings, workstreams, and completion gates.
- [Citing a record](./citations.md) — the suggested citation on `/policies/[id]`: its patterns per policy type, what is approximate, and how to check it.
- [This week](./this-week.md) — how `/this-week` picks its window and items on both sites.
- [Research interface](./research-interface.md) — register and A2J interface architecture and their shared boundaries.
- [Design direction](./design-direction.md) and [editorial index](./ui-editorial-index.md) — the visual identity and where it goes next.
- [Re-confirm sweep, 26 Nov 2026](./reports/2026-11-26-reconfirm-sweep/README.md) — why most January 2027 records could not be batched, and the review plan to sign them before 4 January.
- [WebMCP research note](./research/webmcp.md) — status of WebMCP and the scope Policai would expose.
- [Network relationship explorer concept](./design/policai-network-concept-02.md) — retired design for the old `/network` force graph, replaced by the coverage map (#302); kept for history.

## Canonical Sources

- Root overview and local setup live in [`README.md`](../README.md).
- Agent and repo workflow guidance live in [`AGENTS.md`](../AGENTS.md). Do not add parallel agent files such as `CLAUDE.md`; keep this guidance consolidated.
- Script-specific entrypoints are summarised in [`scripts/README.md`](../scripts/README.md).

## Documentation Standard

Keep docs HADS-aligned:

- **Honest:** describe the code that exists now; call out legacy names instead of pretending they are current.
- **Actionable:** include exact commands, paths, environment variables, and verification steps.
- **Durable:** avoid vendor/model claims that drift quickly unless the code depends on them.
- **Specific:** prefer concrete project paths and behaviours over generic advice.

## Cleanup Rule

Prefer extending the existing docs above instead of adding more root-level `.md` files for the same topic. If a document is only relevant to one subsystem, keep it under `docs/`.
