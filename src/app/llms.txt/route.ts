import { NextResponse } from 'next/server';

export const dynamic = 'force-static';
export const revalidate = 3600;

const LLMS_TXT = `# Policai — Australian AI Policy Register

> Policai (https://policai.org) is a public, SHA-256-provenanced register of Australian federal, state, territory, and court AI legislation, regulations, practice notes, frameworks, and guidance. General information only; not legal advice.

## Clause-Level & Semantic Retrieval APIs

- Hybrid semantic & pinpoint clause search: https://policai.org/api/search/clauses?q=<query>&jurisdiction=<id>&legalForce=<force>&clauseKind=<kind>&limit=12
- Per-instrument structured chunks (JSON): https://policai.org/api/policies/{id}/chunks
- Per-instrument structured chunks (JSONL / RAG): https://policai.org/api/policies/{id}/chunks?format=jsonl
- Per-instrument structured chunks (Markdown): https://policai.org/api/policies/{id}/chunks?format=md
- Chunks outline manifest: https://policai.org/api/chunks/manifest

## Register & Structured Open Data

- Policy register API: https://policai.org/api/policies
- Single policy Markdown: https://policai.org/api/policies/{id}/markdown
- Verified court AI requirements: https://policai.org/api/court-requirements
- Rule finder by organisation profile: https://policai.org/api/rule-finder
- Verified audit catalog snapshot: https://policai.org/data/audit-catalog.json
- Sector compliance guides: https://policai.org/guides (court-ai-rules, privacy-adm-app-1-7, financial-services-ai, government-ai-frameworks, health-and-cyber-ai)
- Browser WebMCP tools: search_policies, get_policy, search_court_requirements, list_developments, find_rules, search_clauses

## Provenance & Licence Tiering

Every chunk carries its official sourceUrl, sourceContentHash (SHA-256), chunkHash, locator, AGLC4 citation, and reproductionTier:
- verbatim_full: CC-BY-4.0 / CC-BY-3.0-AU or explicitly cleared permissive sources (full verbatim clause text included).
- pinpoint_excerpt: Restricted, custom, or unmapped sources (bounded <=300-character verbatim excerpt + pinpoint + link to official sourceUrl).
`;

export function GET() {
  return new NextResponse(LLMS_TXT, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
