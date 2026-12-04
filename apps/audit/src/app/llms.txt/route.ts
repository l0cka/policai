import { NextResponse } from 'next/server';
import { MCP_PROTOCOL_VERSION, MCP_TOOLS } from '@/lib/agent-mcp';
import { API_PLAN_QUOTAS } from '@/lib/api-keys';
import { isBetaModeEnabled } from '@/lib/beta-gate';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';

const LLMS_TXT_BODY = [
  '# Policai Audit (audit.policai.org)',
  '',
  '> Organisation AI audit-readiness, private document triage, and SHA-256 regulatory drift monitoring for Australian courts, regulators, and government instruments. General information and source-evidence infrastructure only, not legal advice.',
  '',
  '## Public Free Register vs Paid Workspace API',
  '',
  '- Free public Australian AI policy register, public clause search, and public read endpoints: https://policai.org/llms.txt',
  '- Paid organisation workspace API keys, quotas, and MCP connection settings: https://audit.policai.org/workspaces/api-keys',
  '- Pricing and plan tiers: https://audit.policai.org/pricing',
  '',
  '## Authentication',
  '',
  '- Scheme: `Authorization: Bearer pa_live_<token>`',
  '- Keys are minted by workspace auditors or owners on Practitioner, Team, or Enterprise plans and strictly scoped server-side to one organisation.',
  '- Plaintext keys are displayed once at creation and stored as SHA-256 hashes only.',
  '',
  '## Human-Attestation Guardrail',
  '',
  '- API keys are strictly restricted to `viewer` or `contributor` roles (never `auditor` or `owner`).',
  '- Agents may inspect assessments, obligations, drift events, AI system inventories, run private document triage (zero outbound HTTP fetches of customer text), and escalate findings to `gap_identified`.',
  '- Agents can NEVER submit formal `evidence_recorded` or `not_applicable_documented` attestations or acknowledge regulatory drift. Those remain strictly human auditor/owner actions.',
  '',
  '## Stateless Streamable HTTP MCP Endpoint',
  '',
  '- Endpoint: `POST https://audit.policai.org/mcp` (CORS `OPTIONS` supported)',
  `- Protocol: JSON-RPC 2.0, MCP version \`${MCP_PROTOCOL_VERSION}\``,
  '- Server info: `policai-audit` v1.0.0',
  '- Tools:',
  ...MCP_TOOLS.map(
    (tool) =>
      `  - \`${tool.name}\` (scope: \`${tool.requiredScope}\`${tool.requiresContributor ? ', contributor key required' : ''}): ${tool.description}`,
  ),
  '',
  '## Versioned REST API (`/api/v1/*`)',
  '',
  '- `GET https://audit.policai.org/api/v1/assessments` (scope: `read:assessments`) — list org assessments or fetch obligations with verbatim quotes and SHA-256 provenance via `?assessmentId=<uuid>`',
  '- `GET https://audit.policai.org/api/v1/drift` (scope: `read:drift`) — list org regulatory drift events including section-level `diffSummary` clause diffs',
  '- `GET https://audit.policai.org/api/v1/reviews?assessmentId=<uuid>` (scope: `read:assessments`) — list document reviews for an assessment',
  '- `POST https://audit.policai.org/api/v1/reviews` (scope: `write:reviews`, contributor key) — run private document triage with zero outbound HTTP calls',
  '',
  '## Plan Quotas (Monthly)',
  '',
  `- Free: ${API_PLAN_QUOTAS.free.maxKeys} keys, ${API_PLAN_QUOTAS.free.monthlyCalls} calls/month, ${API_PLAN_QUOTAS.free.monthlyTriages} triages/month`,
  `- Practitioner: up to ${API_PLAN_QUOTAS.practitioner.maxKeys} keys, ${API_PLAN_QUOTAS.practitioner.monthlyCalls} calls/month, ${API_PLAN_QUOTAS.practitioner.monthlyTriages} private document triages/month`,
  `- Team / Law Firm: up to ${API_PLAN_QUOTAS.team.maxKeys} keys, ${API_PLAN_QUOTAS.team.monthlyCalls} calls/month, ${API_PLAN_QUOTAS.team.monthlyTriages} private document triages/month, HMAC-SHA256 signed GRC drift webhooks`,
  `- Enterprise / Government: unlimited keys, ${API_PLAN_QUOTAS.enterprise.monthlyCalls} calls/month, ${API_PLAN_QUOTAS.enterprise.monthlyTriages} private document triages/month, HMAC-SHA256 signed GRC drift webhooks`,
  '',
  '## Signed GRC Drift Webhooks (Team & Enterprise)',
  '',
  '- Headers: `X-Policai-Timestamp` (Unix seconds) and `X-Policai-Signature-256: sha256=<hex>` over `${timestamp}.${rawBody}`',
  '- Payload includes `assessmentId`, `policyId`, `previousSourceHash`, `newSourceHash`, `diffSummary`, `impactedSystemIds`, and `policaiUrl`.',
  '',
  '## Legal Boundary',
  '',
  NON_LEGAL_ADVICE_NOTICE,
  '',
].join('\n');

export async function GET() {
  const betaNote = isBetaModeEnabled()
    ? [
        '## Availability',
        '',
        '- Policai Audit is currently in Private Beta. Public visitors can preview the sample workspace (/demo) and sample board brief (/pack/sample); workspaces, sign-in, and checkout require a beta invite code or email audit@policai.org.',
        '',
      ].join('\n')
    : '';
  const body = betaNote ? `${LLMS_TXT_BODY}\n${betaNote}` : LLMS_TXT_BODY;
  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': isBetaModeEnabled() ? 'public, max-age=300' : 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
