'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { PageBar } from '@/components/layout/PageBar';
import {
  API_KEY_SCOPES,
  buildMcpClientConfigSnippet,
  VIEWER_ALLOWED_SCOPES,
  WRITE_API_KEY_SCOPES,
  type ApiKeyRecord,
  type ApiKeyRole,
  type ApiKeyScope,
  type OrgApiUsageSummary,
} from '@/lib/api-keys-types';
import type { OrgRole } from '@/lib/auth';
import { NON_LEGAL_ADVICE_NOTICE } from '@/lib/export-pack';
import { SUBSCRIPTION_PLANS, type SubscriptionPlan } from '@/lib/pricing';
import { hasMinimumRole } from '@/lib/roles';
import './api-keys.css';

export interface ApiKeysPanelProps {
  orgName: string;
  plan: SubscriptionPlan;
  planStatus: string;
  userRole: OrgRole;
  initialKeys: readonly ApiKeyRecord[];
  initialUsage: OrgApiUsageSummary;
  migrationPending: boolean;
}

const SCOPE_LABELS: Readonly<Record<ApiKeyScope, { title: string; detail: string }>> = {
  'read:assessments': {
    title: 'read:assessments',
    detail: 'List assessments, obligations, reviews, and export packs.',
  },
  'read:clauses': {
    title: 'read:clauses',
    detail: 'Run private semantic clause search over scoped instruments.',
  },
  'read:drift': {
    title: 'read:drift',
    detail: 'Inspect regulatory SHA-256 drift events and clause diffs.',
  },
  'read:systems': {
    title: 'read:systems',
    detail: 'List AI systems, APP 1.7 ADM flags, and drift impact.',
  },
  'write:reviews': {
    title: 'write:reviews',
    detail: 'Run private document triage (contributor key only).',
  },
  'write:gaps': {
    title: 'write:gaps',
    detail: 'Escalate review findings to gap_identified only (contributor key only).',
  },
};

export function computeQuotaPercent(used: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

export async function createApiKeyAction(input: {
  name: string;
  role: ApiKeyRole;
  scopes: ApiKeyScope[];
  expiresAt: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ apiKey: ApiKeyRecord; plaintextKey: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl('/api/workspaces/api-keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: input.name,
      role: input.role,
      scopes: input.scopes,
      expiresAt: input.expiresAt,
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    apiKey?: ApiKeyRecord;
    plaintextKey?: string;
    error?: string;
  };
  if (!response.ok || !payload.apiKey || !payload.plaintextKey) {
    throw new Error(payload.error || 'Could not create API key.');
  }
  return {
    apiKey: payload.apiKey,
    plaintextKey: payload.plaintextKey,
  };
}

export async function revokeApiKeyAction(input: {
  keyId: string;
  fetchImpl?: typeof fetch;
}): Promise<{ keyId: string; revokedAt: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(`/api/workspaces/api-keys/${encodeURIComponent(input.keyId)}`, {
    method: 'DELETE',
  });
  const payload = (await response.json().catch(() => ({}))) as {
    keyId?: string;
    revokedAt?: string;
    error?: string;
  };
  if (!response.ok || !payload.revokedAt) {
    throw new Error(payload.error || 'Could not revoke API key.');
  }
  return {
    keyId: payload.keyId ?? input.keyId,
    revokedAt: payload.revokedAt,
  };
}

function formatDate(iso: string | null): string {
  if (!iso) return 'Never';
  return iso.slice(0, 10);
}

function keyStatus(record: ApiKeyRecord): 'Active' | 'Revoked' | 'Expired' {
  if (record.revokedAt) return 'Revoked';
  if (record.expiresAt && new Date(record.expiresAt).getTime() <= Date.now()) {
    return 'Expired';
  }
  return 'Active';
}

function resolveExpiryIso(daysOption: string): string | null {
  const days = Number.parseInt(daysOption, 10);
  if (!Number.isFinite(days) || days <= 0) return null;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function ApiKeysPanel({
  orgName,
  plan,
  planStatus,
  userRole,
  initialKeys,
  initialUsage,
  migrationPending,
}: ApiKeysPanelProps) {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([...initialKeys]);
  const [usage, setUsage] = useState<OrgApiUsageSummary>(initialUsage);
  const [name, setName] = useState('');
  const [role, setRole] = useState<ApiKeyRole>('viewer');
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>([...VIEWER_ALLOWED_SCOPES]);
  const [expiryDays, setExpiryDays] = useState('90');
  const [revealedKey, setRevealedKey] = useState<{ name: string; plaintextKey: string } | null>(
    null,
  );
  const [copiedTarget, setCopiedTarget] = useState<'key' | 'mcp' | null>(null);
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const planDef = SUBSCRIPTION_PLANS[plan];
  const canManage = hasMinimumRole(userRole, 'auditor');
  const isPaidPlan = usage.quota.maxKeys === null || usage.quota.maxKeys > 0;
  const atKeyLimit =
    usage.quota.maxKeys !== null && usage.activeKeys >= usage.quota.maxKeys;
  const callsPct = computeQuotaPercent(usage.monthlyCallsUsed, usage.quota.monthlyCalls);
  const triagesPct = computeQuotaPercent(usage.monthlyTriagesUsed, usage.quota.monthlyTriages);
  const mcpSnippet = buildMcpClientConfigSnippet(
    revealedKey?.plaintextKey ?? 'pa_live_YOUR_API_KEY',
  );

  const handleRoleChange = (nextRole: ApiKeyRole) => {
    setRole(nextRole);
    if (nextRole === 'viewer') {
      setSelectedScopes((current) =>
        current.filter((scope) => !WRITE_API_KEY_SCOPES.has(scope)),
      );
    }
  };

  const toggleScope = (scope: ApiKeyScope) => {
    if (role === 'viewer' && WRITE_API_KEY_SCOPES.has(scope)) return;
    setSelectedScopes((current) =>
      current.includes(scope)
        ? current.filter((item) => item !== scope)
        : [...current, scope],
    );
  };

  const handleCopy = async (value: string, target: 'key' | 'mcp') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      setErrorMessage('Clipboard copy failed. Select and copy the text manually.');
    }
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setBusy(true);
    try {
      const created = await createApiKeyAction({
        name,
        role,
        scopes: selectedScopes,
        expiresAt: resolveExpiryIso(expiryDays),
      });
      setKeys((current) => [created.apiKey, ...current]);
      setUsage((current) => ({ ...current, activeKeys: current.activeKeys + 1 }));
      setRevealedKey({
        name: created.apiKey.name,
        plaintextKey: created.plaintextKey,
      });
      setName('');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not create API key.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (keyId: string) => {
    setErrorMessage(null);
    setRevokingId(keyId);
    try {
      const revoked = await revokeApiKeyAction({ keyId });
      setKeys((current) =>
        current.map((item) =>
          item.id === keyId ? { ...item, revokedAt: revoked.revokedAt } : item,
        ),
      );
      setUsage((current) => ({
        ...current,
        activeKeys: Math.max(0, current.activeKeys - 1),
      }));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not revoke API key.');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <section className="api-keys-page">
      <PageBar
        breadcrumb={
          <>
            <Link href="/workspaces">Workspaces</Link>
            <span aria-hidden="true">/</span>
          </>
        }
        title="API & MCP"
        count={`${orgName} · ${planDef.name} (${planStatus}) · Role: ${userRole}`}
        actions={
          <Link href="/workspaces" className="btn btn-secondary btn-sm">
            Back to assessments
          </Link>
        }
      />

      <div className="api-keys-body">
        {migrationPending ? (
          <div className="api-keys-callout api-keys-callout--warn" role="status">
            <strong>Database migration pending.</strong>
            <span>
              Apply <code>0008_api_keys_and_usage.sql</code> before minting or tracking API keys.
            </span>
          </div>
        ) : null}

        {!isPaidPlan ? (
          <div className="api-keys-callout api-keys-callout--warn" role="status">
            <strong>Paid workspace plan required for API keys and remote MCP access.</strong>
            <span>
              Upgrade to Practitioner (1,000 calls/month, 25 triages/month), Team (10,000 calls/month,
              signed GRC drift webhooks), or Enterprise to connect agents to your private workspace.
            </span>
            <div className="api-keys-actions">
              <Link href="/workspaces?upgrade=1" className="btn btn-sm">
                Upgrade workspace
              </Link>
              <Link href="/pricing" className="btn btn-secondary btn-sm">
                Compare plans
              </Link>
            </div>
          </div>
        ) : null}

        <div className="api-keys-quota-grid" aria-label="Plan API quotas">
          <div className="api-keys-stat">
            <span className="api-keys-stat-label">Active API keys</span>
            <span className="api-keys-stat-value">
              {usage.activeKeys} / {usage.quota.maxKeys === null ? 'Unlimited' : usage.quota.maxKeys}
            </span>
            <span className="api-keys-stat-sub">Scoped to {orgName}</span>
          </div>

          <div className="api-keys-stat">
            <span className="api-keys-stat-label">Monthly API &amp; MCP calls</span>
            <span className="api-keys-stat-value">
              {usage.monthlyCallsUsed.toLocaleString('en-AU')} /{' '}
              {usage.quota.monthlyCalls.toLocaleString('en-AU')}
            </span>
            <div
              className="api-keys-meter"
              role="progressbar"
              aria-label="Monthly API and MCP calls used"
              aria-valuenow={usage.monthlyCallsUsed}
              aria-valuemin={0}
              aria-valuemax={usage.quota.monthlyCalls}
            >
              <div
                className={`api-keys-meter-fill${
                  callsPct >= 100
                    ? ' api-keys-meter-fill--full'
                    : callsPct >= 80
                      ? ' api-keys-meter-fill--warn'
                      : ''
                }`}
                style={{ width: `${callsPct}%` }}
              />
            </div>
            <span className="api-keys-stat-sub">
              Resets {formatDate(usage.periodEnd)} UTC
            </span>
          </div>

          <div className="api-keys-stat">
            <span className="api-keys-stat-label">Private document triages</span>
            <span className="api-keys-stat-value">
              {usage.monthlyTriagesUsed.toLocaleString('en-AU')} /{' '}
              {usage.quota.monthlyTriages.toLocaleString('en-AU')}
            </span>
            <div
              className="api-keys-meter"
              role="progressbar"
              aria-label="Monthly private document triages used"
              aria-valuenow={usage.monthlyTriagesUsed}
              aria-valuemin={0}
              aria-valuemax={usage.quota.monthlyTriages}
            >
              <div
                className={`api-keys-meter-fill${
                  triagesPct >= 100
                    ? ' api-keys-meter-fill--full'
                    : triagesPct >= 80
                      ? ' api-keys-meter-fill--warn'
                      : ''
                }`}
                style={{ width: `${triagesPct}%` }}
              />
            </div>
            <span className="api-keys-stat-sub">Zero outbound fetches of customer text</span>
          </div>

          <div className="api-keys-stat">
            <span className="api-keys-stat-label">Signed GRC drift webhooks</span>
            <span className="api-keys-stat-value">
              {usage.quota.signedWebhooks ? 'Included' : 'Team / Enterprise'}
            </span>
            <span className="api-keys-stat-sub">
              HMAC-SHA256 (<code>X-Policai-Signature-256</code>)
            </span>
          </div>
        </div>

        <div className="api-keys-callout">
          <strong>Human-Attestation Guardrail</strong>
          <span>
            API keys may only hold <code>viewer</code> or <code>contributor</code> roles — never{' '}
            <code>auditor</code> or <code>owner</code>. Agents can inspect obligations, run private
            document triage, and escalate findings to <code>gap_identified</code>, but cannot submit
            formal <code>evidence_recorded</code> or <code>not_applicable_documented</code>{' '}
            attestations or acknowledge regulatory drift.
          </span>
          <span className="field-hint">{NON_LEGAL_ADVICE_NOTICE}</span>
        </div>

        {revealedKey ? (
          <div className="api-keys-callout api-keys-callout--reveal" role="status">
            <strong>Copy your new API key now ({revealedKey.name})</strong>
            <span>
              This plaintext key is shown once and never stored in readable form. Store it in your
              secret manager or MCP client configuration.
            </span>
            <div className="api-keys-secret-row">
              <code className="api-keys-secret-code">{revealedKey.plaintextKey}</code>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => handleCopy(revealedKey.plaintextKey, 'key')}
              >
                {copiedTarget === 'key' ? 'Copied' : 'Copy key'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRevealedKey(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        {errorMessage ? (
          <div className="api-keys-callout api-keys-callout--error" role="alert">
            {errorMessage}
          </div>
        ) : null}

        <div className="api-keys-section">
          <div className="api-keys-section-head">
            <h2 className="section-title">Create Bearer API key</h2>
            <span className="field-hint">Auditors and owners only</span>
          </div>

          {!canManage ? (
            <p className="field-hint">
              Auditor or owner role is required to create or revoke organisation API keys.
            </p>
          ) : (
            <form className="api-keys-form" onSubmit={handleCreate}>
              <div className="api-keys-form-row">
                <label className="field">
                  <span>Key label</span>
                  <input
                    name="keyName"
                    type="text"
                    className="input"
                    required
                    minLength={3}
                    maxLength={120}
                    placeholder="e.g. Claude Desktop — Governance Review"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    disabled={!isPaidPlan || atKeyLimit || migrationPending || busy}
                  />
                </label>

                <label className="field">
                  <span>Role (machine-key cap)</span>
                  <select
                    name="keyRole"
                    className="select"
                    value={role}
                    onChange={(event) => handleRoleChange(event.target.value as ApiKeyRole)}
                    disabled={!isPaidPlan || atKeyLimit || migrationPending || busy}
                  >
                    <option value="viewer">viewer (read-only)</option>
                    <option value="contributor">
                      contributor (read + private triage &amp; gap escalation)
                    </option>
                  </select>
                </label>

                <label className="field">
                  <span>Expiry</span>
                  <select
                    name="keyExpiry"
                    className="select"
                    value={expiryDays}
                    onChange={(event) => setExpiryDays(event.target.value)}
                    disabled={!isPaidPlan || atKeyLimit || migrationPending || busy}
                  >
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="365">365 days</option>
                    <option value="0">No expiry</option>
                  </select>
                </label>
              </div>

              <fieldset className="api-keys-scopes-fieldset">
                <legend>Scopes</legend>
                <div className="api-keys-scope-grid">
                  {API_KEY_SCOPES.map((scope) => {
                    const writeOnly = WRITE_API_KEY_SCOPES.has(scope);
                    const disabled =
                      !isPaidPlan ||
                      atKeyLimit ||
                      migrationPending ||
                      busy ||
                      (role === 'viewer' && writeOnly);
                    const checked = selectedScopes.includes(scope);
                    return (
                      <label
                        key={scope}
                        className={`api-keys-scope-option${
                          disabled ? ' api-keys-scope-option--disabled' : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          name="scopes"
                          value={scope}
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggleScope(scope)}
                        />
                        <span>
                          <code>{SCOPE_LABELS[scope].title}</code>
                          <br />
                          <span className="field-hint">{SCOPE_LABELS[scope].detail}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="api-keys-actions">
                <button
                  type="submit"
                  className="btn"
                  disabled={
                    !isPaidPlan ||
                    atKeyLimit ||
                    migrationPending ||
                    busy ||
                    selectedScopes.length === 0
                  }
                >
                  {busy ? 'Creating key…' : 'Create API key'}
                </button>
                {atKeyLimit && isPaidPlan ? (
                  <span className="field-hint">
                    Active key limit reached for your {planDef.name} plan. Revoke an existing key or
                    upgrade.
                  </span>
                ) : null}
              </div>
            </form>
          )}
        </div>

        <div className="api-keys-section">
          <div className="api-keys-section-head">
            <h2 className="section-title">Organisation API keys</h2>
            <span className="field-hint">{keys.length} total</span>
          </div>

          {keys.length === 0 ? (
            <p className="field-hint">No API keys created for this workspace yet.</p>
          ) : (
            <div className="api-keys-table-wrap">
              <table className="api-keys-table">
                <thead>
                  <tr>
                    <th>Name &amp; prefix</th>
                    <th>Role</th>
                    <th>Scopes</th>
                    <th>Last used</th>
                    <th>Expires</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {keys.map((item) => {
                    const status = keyStatus(item);
                    const active = status === 'Active';
                    return (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.name}</strong>
                          <div>
                            <code>{item.keyPrefix}…</code>
                          </div>
                        </td>
                        <td>
                          <span className="api-keys-pill api-keys-pill--role">{item.role}</span>
                        </td>
                        <td>
                          <div className="api-keys-scope-list">
                            {item.scopes.map((scope) => (
                              <span key={scope} className="api-keys-scope-tag">
                                {scope}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>{formatDate(item.lastUsedAt)}</td>
                        <td>{item.expiresAt ? formatDate(item.expiresAt) : 'Never'}</td>
                        <td>
                          <span
                            className={`api-keys-pill ${
                              active ? 'api-keys-pill--active' : 'api-keys-pill--revoked'
                            }`}
                          >
                            {status}
                          </span>
                        </td>
                        <td>
                          {canManage && active ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={revokingId === item.id}
                              onClick={() => handleRevoke(item.id)}
                            >
                              {revokingId === item.id ? 'Revoking…' : 'Revoke'}
                            </button>
                          ) : (
                            <span className="field-hint">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="api-keys-section">
          <div className="api-keys-section-head">
            <h2 className="section-title">Connect via Remote MCP or REST API</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleCopy(mcpSnippet, 'mcp')}
            >
              {copiedTarget === 'mcp' ? 'Copied MCP config' : 'Copy MCP config'}
            </button>
          </div>
          <p className="field-hint">
            Stateless Streamable HTTP MCP endpoint: <code>https://audit.policai.org/mcp</code> ·
            Versioned REST API: <code>/api/v1/assessments</code>, <code>/api/v1/drift</code>,{' '}
            <code>/api/v1/reviews</code> · Agent reference:{' '}
            <a href="/llms.txt">
              <code>/llms.txt</code>
            </a>
          </p>
          <pre className="api-keys-code-block">
            <code>{mcpSnippet}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}
