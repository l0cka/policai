import { NextResponse } from 'next/server';

export const dynamic = 'force-static';
export const revalidate = 3600;

const LLMS_TXT = `# Policai A2J — Australian Access to Justice Radar

> Policai A2J (https://a2j.policai.org) is a public daily watch on Australian pro bono, legal assistance, funding, law reform and tech-and-justice signals for pro bono coordinators, community legal centres and legal assistance teams. General information only; not legal advice. Every item links to its source.

## Public Pages

- Radar feed: https://a2j.policai.org/
- Weekly brief: https://a2j.policai.org/this-week
- Deadlines: https://a2j.policai.org/deadlines
- Legal assistance sector map & directory: https://a2j.policai.org/sector
- Collector source health: https://a2j.policai.org/health

## Read-Only Practitioner APIs

- Search signals: https://a2j.policai.org/api/signals?q=<query>&stream=<news|law_reform|funding|tech_justice>&opportunity=<true|false>&days=<1-365>&limit=<1-50>&page=<n>
- List deadlines: https://a2j.policai.org/api/deadlines?status=<closing|calendar|closed|all>&withinDays=<1-365>&closedDays=<0-90>&limit=<1-100>
- Weekly brief: https://a2j.policai.org/api/this-week?deadlineLimit=<1-25>&signalLimit=<1-25>
- Sector directory: https://a2j.policai.org/api/sector?q=<query>&jurisdiction=<national|NSW|VIC|QLD|WA|SA|TAS|ACT|NT>&tier=<tier>&category=<legal_aid|clc|wls|atsils|fvpls|clearinghouse>&limit=<1-100>
- Source health status: https://a2j.policai.org/api/status
- First-contact intake lookup (fail-closed until human review): https://a2j.policai.org/api/first-contact?state=<STATE>&problem=<PROBLEM>

## Feeds

- Recent signals (Atom 1.0): https://a2j.policai.org/feed.xml
- Upcoming deadlines (iCalendar / RFC 5545): https://a2j.policai.org/deadlines.ics

## MCP Endpoint

- Streamable HTTP JSON-RPC endpoint: https://a2j.policai.org/mcp (server: policai-a2j, protocol: 2025-06-18, CORS enabled)
- Read-only tools:
  - find_first_contact: Find first-contact free legal help referrals by state, postcode and problem (fail-closed until human-reviewed)
  - list_a2j_deadlines: List upcoming consultation, grant and pro bono closing dates
  - search_a2j_signals: Search relevant radar signals respecting source excerpt terms
  - get_a2j_this_week: Retrieve the collection-anchored seven-day brief
  - search_a2j_sector: Search the researched Australian legal assistance sector directory

## Sister Policai Services

- Policai Register (Australian AI rules, court practice notes and guidance): https://policai.org (LLM index: https://policai.org/llms.txt)
- Policai Audit (Private AI compliance audit packs and workspaces): https://audit.policai.org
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
