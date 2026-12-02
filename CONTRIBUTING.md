# Contributing to Policai

Thanks for your interest in contributing to Policai! This guide covers the basics for getting started.

## Getting Started

1. Fork the repository
2. Clone your fork and create a branch from `main`:
   ```bash
   git clone https://github.com/<your-username>/policai.git
   cd policai
   git checkout -b feat/your-feature
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Optionally copy `.env.example` if you are configuring local MCP, Firecrawl, or Signal settings (the site and collector run with no environment variables):
   ```bash
   cp .env.example .env.local
   ```
5. Start the dev server:
   ```bash
   npm run dev
   ```

## Development Workflow

### Before You Start

- Check existing [issues](https://github.com/l0cka/policai/issues) to avoid duplicate work
- For large changes, open an issue first to discuss the approach
- Look at `AGENTS.md` for codebase conventions and architecture details

### Making Changes

- Create a feature branch from `main` (`feat/`, `fix/`, `docs/` prefixes)
- Follow existing code conventions (see `AGENTS.md` for details)
- Keep changes focused — one feature or fix per PR
- Add tests for new functionality where practical

### Code Style

- TypeScript strict mode
- PascalCase for components and types, camelCase for functions and variables
- All types in `src/types/index.ts` — import from `@/types`
- Use `cn()` from `@/lib/utils` for conditional Tailwind classes
- shadcn/ui components follow the New York style variant

### Running Checks

Before submitting a PR, make sure everything passes:

```bash
npm run check       # ESLint, strict TypeScript, knip unused checks, Vitest, data validation, and production build
```

For narrower local loops, run `npm run lint`, `npm run typecheck`, `npm run check:unused`, `npm run test`, or `npm run build` individually.

## Pull Requests

1. Push your branch and open a PR against `main`
2. Fill in the PR template
3. Ensure CI checks pass (`npm run check` locally covers lint, strict
   TypeScript, `check:unused`, tests, data validation, and the production build)
4. Keep the PR description clear — explain what and why

### PR Size

Smaller PRs are easier to review. If your change is large, consider splitting it into smaller PRs that can be reviewed independently.

## Reporting Issues

- Use the issue templates (bug report or feature request)
- Include steps to reproduce for bugs
- Check existing issues before creating a new one

## Data Sources

Policai tracks Australian government AI policy. If you know of a .gov.au source we're missing, open an issue with the URL — or add it to `src/lib/pipeline/sources.ts` yourself and verify it with `npm run collect -- --dry-run --source=<id>`.

## Data Corrections

Canonical editorial data lives in `data/*.json`; only operationally safe public
artifacts such as `public/data/meta.json` remain under `public/`. Corrections are
ordinary pull requests: edit the canonical record (or use the local staged MCP
workflow), keep `sourceUrl` pointing at the official instrument, stamp verified
source evidence and review metadata, and run `npm run validate:data` before
pushing. The `/data/*.json` website routes are filtered public projections, not
files to edit.

## Environment Variables

The site and collector run with no environment variables. The local editorial
MCP and the Signal recovery CLI use these optional settings:

| Variable | Required | Purpose |
|----------|----------|---------|
| `POLICAI_MCP_WRITE` | For MCP ingest | `1` registers the local MCP source-ingest write tools |
| `POLICAI_MCP_ADMIN_TOKEN` | For recovery apply | Authorises `npm run signal:reviews` recovery apply |

## License

By contributing, you agree that your contributions will be licensed under the [AGPL-3.0 License](LICENSE).
