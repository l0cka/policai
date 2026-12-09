import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { API_PLAN_QUOTAS, type ApiKeyRecord, type OrgApiUsageSummary } from '@/lib/api-keys-types';
import {
  ApiKeysPanel,
  computeQuotaPercent,
  createApiKeyAction,
  revokeApiKeyAction,
} from './ApiKeysPanel';

const SAMPLE_KEY: ApiKeyRecord = {
  id: '33333333-3333-4333-8333-333333333333',
  orgId: '11111111-1111-4111-8111-111111111111',
  createdBy: '22222222-2222-4222-8222-222222222222',
  createdByEmail: 'auditor@harbour.example',
  name: 'Governance Review Agent',
  keyPrefix: 'pa_live_abcdef12',
  role: 'contributor',
  scopes: ['read:assessments', 'read:drift', 'write:reviews'],
  lastUsedAt: '2026-12-04T03:00:00.000Z',
  expiresAt: '2027-03-04T00:00:00.000Z',
  revokedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
};

const TEAM_USAGE: OrgApiUsageSummary = {
  periodStart: '2026-12-01T00:00:00.000Z',
  periodEnd: '2027-01-01T00:00:00.000Z',
  plan: 'team',
  quota: API_PLAN_QUOTAS.team,
  activeKeys: 1,
  monthlyCallsUsed: 240,
  monthlyTriagesUsed: 12,
  clauseSearchesUsed: 40,
  migrationPending: false,
};

function renderPanel(overrides: Partial<React.ComponentProps<typeof ApiKeysPanel>> = {}) {
  return renderToStaticMarkup(
    <ApiKeysPanel
      orgName="Harbour Legal"
      plan="team"
      planStatus="active"
      userRole="owner"
      initialKeys={[SAMPLE_KEY]}
      initialUsage={TEAM_USAGE}
      migrationPending={false}
      {...overrides}
    />,
  );
}

describe('ApiKeysPanel', () => {
  it('renders plan quota bars, Human-Attestation Guardrail, key inventory, and MCP snippet', () => {
    const html = renderPanel();

    expect(html).toContain('API &amp; MCP');
    expect(html).toContain('1 / 10');
    expect(html).toContain('240 / 10,000');
    expect(html).toContain('12 / 150');
    expect(html).toContain('Human-Attestation Guardrail');
    expect(html).toContain('Governance Review Agent');
    expect(html).toContain('pa_live_abcdef12');
    expect(html).toContain('https://audit.policai.org/mcp');
    expect(html).toContain('Create API key');
    expect(html).toContain('Revoke');
    expect(html).toContain('value="viewer"');
    expect(html).toContain('value="contributor"');
    expect(html).not.toContain('value="auditor"');
    expect(html).not.toContain('value="owner"');
  });

  it('shows upgrade banner on free plan and hides management controls for contributors/viewers', () => {
    const freeHtml = renderPanel({
      plan: 'free',
      initialKeys: [],
      initialUsage: {
        ...TEAM_USAGE,
        plan: 'free',
        quota: API_PLAN_QUOTAS.free,
        activeKeys: 0,
        monthlyCallsUsed: 0,
        monthlyTriagesUsed: 0,
      },
    });
    expect(freeHtml).toContain('Paid workspace plan required');
    expect(freeHtml).toContain('/workspaces?upgrade=1');

    const viewerHtml = renderPanel({ userRole: 'viewer' });
    expect(viewerHtml).toContain('Auditor or owner role is required');
    expect(viewerHtml).not.toContain('Create API key');
    expect(viewerHtml).not.toContain('>Revoke<');
  });

  it('computes quota percentages safely and calls workspace API key endpoints', async () => {
    expect(computeQuotaPercent(0, 0)).toBe(0);
    expect(computeQuotaPercent(250, 1000)).toBe(25);
    expect(computeQuotaPercent(1500, 1000)).toBe(100);

    const postFetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          apiKey: SAMPLE_KEY,
          plaintextKey: `pa_live_${'d'.repeat(48)}`,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const created = await createApiKeyAction({
      name: 'Governance Review Agent',
      role: 'contributor',
      scopes: ['read:assessments', 'write:reviews'],
      expiresAt: null,
      fetchImpl: postFetch as unknown as typeof fetch,
    });
    expect(created.plaintextKey.startsWith('pa_live_')).toBe(true);
    expect(postFetch.mock.calls[0]?.[0]).toBe('/api/workspaces/api-keys');

    const deleteFetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          revoked: true,
          keyId: SAMPLE_KEY.id,
          revokedAt: '2026-12-04T10:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const revoked = await revokeApiKeyAction({
      keyId: SAMPLE_KEY.id,
      fetchImpl: deleteFetch as unknown as typeof fetch,
    });
    expect(revoked.keyId).toBe(SAMPLE_KEY.id);
    expect(deleteFetch.mock.calls[0]?.[0]).toBe(`/api/workspaces/api-keys/${SAMPLE_KEY.id}`);
  });
});
