import { getCloudflareContext } from '@opennextjs/cloudflare';
import { NextResponse } from 'next/server';
import {
  API_KEY_PREFIX,
  API_KEY_ROLES,
  API_KEY_SCOPES,
  API_PLAN_QUOTAS,
  API_UPGRADE_URL,
  API_USAGE_METRICS,
  buildMcpClientConfigSnippet,
  HUMAN_ATTESTATION_GUARDRAIL_MESSAGE,
  VIEWER_ALLOWED_SCOPES,
  WRITE_API_KEY_SCOPES,
  type ApiKeyAuthContext,
  type ApiKeyRecord,
  type ApiKeyRole,
  type ApiKeyScope,
  type ApiPlanQuota,
  type ApiUsageMetric,
  type OrgApiUsageSummary,
} from './api-keys-types';
import { AuthError, hasMinimumRole, type OrgRole } from './auth';
import { effectiveSubscriptionPlan } from './billing';
import { withDb, type DbQuery } from './db';
import { ConflictError, QuotaExceededError, ValidationError } from './errors';
import type { SubscriptionPlan } from './pricing';
import type { RateLimitBinding } from './rate-limit';
import { isUuid } from './workspace';

export {
  API_KEY_PREFIX,
  API_KEY_ROLES,
  API_KEY_SCOPES,
  API_PLAN_QUOTAS,
  API_UPGRADE_URL,
  API_USAGE_METRICS,
  buildMcpClientConfigSnippet,
  HUMAN_ATTESTATION_GUARDRAIL_MESSAGE,
  QuotaExceededError,
  VIEWER_ALLOWED_SCOPES,
  WRITE_API_KEY_SCOPES,
  type ApiKeyAuthContext,
  type ApiKeyRecord,
  type ApiKeyRole,
  type ApiKeyScope,
  type ApiPlanQuota,
  type ApiUsageMetric,
  type OrgApiUsageSummary,
};

const PG_UNDEFINED_TABLE = '42P01';
const UTF8_ENCODER = new TextEncoder();

export interface CreateOrgApiKeyInput {
  orgId: string;
  actorUserId: string;
  actorEmail?: string | null;
  actorRole: OrgRole;
  plan: SubscriptionPlan;
  planStatus?: string | null;
  name: string;
  role: unknown;
  scopes: unknown;
  expiresAt?: string | null;
  nowMs?: number;
}

export interface AuthenticateBearerOptions {
  query?: DbQuery;
  metric?: ApiUsageMetric;
  units?: number;
  checkQuota?: boolean;
  nowMs?: number;
}

interface ApiKeyDbRow {
  id: string;
  org_id: string;
  created_by: string | null;
  created_by_email?: string | null;
  name: string;
  key_prefix: string;
  role: string;
  scopes: string[] | null;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface BearerLookupDbRow {
  id: string;
  org_id: string;
  org_name: string;
  created_by: string | null;
  name: string;
  key_prefix: string;
  key_hash: string;
  role: string;
  scopes: string[] | null;
  expires_at: string | null;
  revoked_at: string | null;
  plan: SubscriptionPlan;
  plan_status: string;
}

interface AuditRateLimitEnv {
  RATE_LIMIT_AUDIT_API?: RateLimitBinding;
}

export function isUndefinedApiKeysTableError(error: unknown): boolean {
  return (error as { code?: string } | null | undefined)?.code === PG_UNDEFINED_TABLE;
}

export function isApiKeyRole(value: unknown): value is ApiKeyRole {
  return value === 'viewer' || value === 'contributor';
}

export function isApiKeyScope(value: unknown): value is ApiKeyScope {
  return typeof value === 'string' && (API_KEY_SCOPES as readonly string[]).includes(value);
}

export function isSubscriptionPlanTier(value: unknown): value is SubscriptionPlan {
  return (
    value === 'free' ||
    value === 'practitioner' ||
    value === 'team' ||
    value === 'enterprise'
  );
}

export function getPlanApiQuota(plan: SubscriptionPlan): ApiPlanQuota {
  return API_PLAN_QUOTAS[plan];
}

export function assertApiKeyRole(value: unknown): ApiKeyRole {
  if (value === 'auditor' || value === 'owner') {
    throw new ValidationError(HUMAN_ATTESTATION_GUARDRAIL_MESSAGE);
  }
  if (!isApiKeyRole(value)) {
    throw new ValidationError('API key role must be viewer or contributor.');
  }
  return value;
}

export function assertAgentAllowedGapStatus(targetStatus: unknown): void {
  if (targetStatus === undefined || targetStatus === null || targetStatus === 'gap_identified') {
    return;
  }
  throw new AuthError(403, HUMAN_ATTESTATION_GUARDRAIL_MESSAGE);
}

export function validateApiKeyName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new ValidationError('API key name must be between 3 and 120 characters.');
  }
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 120) {
    throw new ValidationError('API key name must be between 3 and 120 characters.');
  }
  return trimmed;
}

export function validateApiKeyScopes(role: ApiKeyRole, rawScopes: unknown): ApiKeyScope[] {
  if (!Array.isArray(rawScopes) || rawScopes.length === 0) {
    throw new ValidationError('Select at least one API key scope.');
  }
  const normalized: ApiKeyScope[] = [];
  const seen = new Set<ApiKeyScope>();
  for (const item of rawScopes) {
    if (!isApiKeyScope(item)) {
      throw new ValidationError(`Unsupported API key scope: ${String(item)}`);
    }
    if (role === 'viewer' && WRITE_API_KEY_SCOPES.has(item)) {
      throw new ValidationError(
        `Viewer API keys cannot include write scope "${item}". Use a contributor key for document triage or gap escalation.`,
      );
    }
    if (!seen.has(item)) {
      seen.add(item);
      normalized.push(item);
    }
  }
  return normalized;
}

function validateExpiresAt(raw: unknown, nowMs: number): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new ValidationError('expiresAt must be a valid ISO timestamp or null.');
  }
  const parsed = new Date(raw.trim());
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError('expiresAt must be a valid ISO timestamp or null.');
  }
  if (parsed.getTime() <= nowMs) {
    throw new ValidationError('expiresAt must be in the future.');
  }
  return parsed.toISOString();
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function generateApiKey(): { plaintextKey: string; keyPrefix: string } {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const plaintextKey = `${API_KEY_PREFIX}${bytesToHex(bytes)}`;
  return {
    plaintextKey,
    keyPrefix: plaintextKey.slice(0, 16),
  };
}

export async function hashApiKey(rawKey: string): Promise<string> {
  const encoded = UTF8_ENCODER.encode(rawKey);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest));
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return null;
  return match[1].trim() || null;
}

export function getCurrentBillingMonthWindow(nowMs: number = Date.now()): {
  periodStart: string;
  periodEnd: string;
} {
  const now = new Date(nowMs);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return {
    periodStart: start.toISOString(),
    periodEnd: end.toISOString(),
  };
}

function mapApiKeyRow(
  row: ApiKeyDbRow,
  fallbackCreatedByEmail: string | null = null,
): ApiKeyRecord {
  const role: ApiKeyRole = isApiKeyRole(row.role) ? row.role : 'viewer';
  const scopes = Array.isArray(row.scopes)
    ? row.scopes.filter((scope): scope is ApiKeyScope => isApiKeyScope(scope))
    : [];
  return {
    id: row.id,
    orgId: row.org_id,
    createdBy: row.created_by,
    createdByEmail: row.created_by_email ?? fallbackCreatedByEmail,
    name: row.name,
    keyPrefix: row.key_prefix,
    role,
    scopes,
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function listOrgApiKeys(
  query: DbQuery,
  orgId: string,
): Promise<{ keys: ApiKeyRecord[]; migrationPending: boolean }> {
  if (!isUuid(orgId)) {
    return { keys: [], migrationPending: false };
  }
  try {
    const res = await query<ApiKeyDbRow>(
      `SELECT k.id, k.org_id, k.created_by, u.email AS created_by_email,
              k.name, k.key_prefix, k.role, k.scopes, k.last_used_at,
              k.expires_at, k.revoked_at, k.created_at
       FROM api_keys k
       LEFT JOIN users u ON u.id = k.created_by
       WHERE k.org_id = $1
       ORDER BY (k.revoked_at IS NULL) DESC, k.created_at DESC
       LIMIT 100`,
      [orgId],
    );
    return {
      keys: res.rows.map((row) => mapApiKeyRow(row)),
      migrationPending: false,
    };
  } catch (error) {
    if (isUndefinedApiKeysTableError(error)) {
      return { keys: [], migrationPending: true };
    }
    throw error;
  }
}

export async function getOrgApiUsageSummary(
  query: DbQuery,
  input: {
    orgId: string;
    plan: SubscriptionPlan;
    planStatus?: string | null;
    nowMs?: number;
  },
): Promise<OrgApiUsageSummary> {
  const nowMs = input.nowMs ?? Date.now();
  const { periodStart, periodEnd } = getCurrentBillingMonthWindow(nowMs);
  const effectivePlan = effectiveSubscriptionPlan({
    plan: input.plan,
    planStatus: input.planStatus,
  });
  const quota = API_PLAN_QUOTAS[effectivePlan];

  if (!isUuid(input.orgId)) {
    return {
      periodStart,
      periodEnd,
      plan: effectivePlan,
      quota,
      activeKeys: 0,
      monthlyCallsUsed: 0,
      monthlyTriagesUsed: 0,
      clauseSearchesUsed: 0,
      migrationPending: false,
    };
  }

  try {
    const [keyCountRes, usageRes] = await Promise.all([
      query<{ count: string }>(
        `SELECT COUNT(*) AS count
         FROM api_keys
         WHERE org_id = $1
           AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > $2::timestamptz)`,
        [input.orgId, new Date(nowMs).toISOString()],
      ),
      query<{
        total_calls: string | null;
        doc_triages: string | null;
        clause_searches: string | null;
      }>(
        `SELECT COALESCE(SUM(units), 0) AS total_calls,
                COALESCE(SUM(units) FILTER (WHERE metric = 'doc_triage'), 0) AS doc_triages,
                COALESCE(SUM(units) FILTER (WHERE metric = 'clause_search'), 0) AS clause_searches
         FROM api_usage_events
         WHERE org_id = $1
           AND created_at >= $2::timestamptz
           AND created_at < $3::timestamptz`,
        [input.orgId, periodStart, periodEnd],
      ),
    ]);

    const usageRow = usageRes.rows[0];
    return {
      periodStart,
      periodEnd,
      plan: effectivePlan,
      quota,
      activeKeys: Number(keyCountRes.rows[0]?.count ?? 0),
      monthlyCallsUsed: Number(usageRow?.total_calls ?? 0),
      monthlyTriagesUsed: Number(usageRow?.doc_triages ?? 0),
      clauseSearchesUsed: Number(usageRow?.clause_searches ?? 0),
      migrationPending: false,
    };
  } catch (error) {
    if (isUndefinedApiKeysTableError(error)) {
      return {
        periodStart,
        periodEnd,
        plan: effectivePlan,
        quota,
        activeKeys: 0,
        monthlyCallsUsed: 0,
        monthlyTriagesUsed: 0,
        clauseSearchesUsed: 0,
        migrationPending: true,
      };
    }
    throw error;
  }
}

export async function assertOrgApiQuota(
  query: DbQuery,
  input: {
    orgId: string;
    planTier: SubscriptionPlan;
    metric: ApiUsageMetric;
    units?: number;
    nowMs?: number;
  },
): Promise<{
  monthlyCallsUsed: number;
  monthlyTriagesUsed: number;
  quota: ApiPlanQuota;
  migrationPending: boolean;
}> {
  const units = Math.max(1, Math.floor(input.units ?? 1));
  const quota = API_PLAN_QUOTAS[input.planTier];
  if (quota.monthlyCalls <= 0) {
    throw new QuotaExceededError(
      `Your ${input.planTier} plan does not include API or MCP access. Upgrade to Practitioner, Team, or Enterprise at ${API_UPGRADE_URL}.`,
      { metric: input.metric, limit: 0, used: 0, plan: input.planTier },
    );
  }

  const nowMs = input.nowMs ?? Date.now();
  const { periodStart, periodEnd } = getCurrentBillingMonthWindow(nowMs);

  let monthlyCallsUsed = 0;
  let monthlyTriagesUsed = 0;
  let migrationPending = false;

  try {
    const usageRes = await query<{
      total_calls: string | null;
      doc_triages: string | null;
    }>(
      `SELECT COALESCE(SUM(units), 0) AS total_calls,
              COALESCE(SUM(units) FILTER (WHERE metric = 'doc_triage'), 0) AS doc_triages
       FROM api_usage_events
       WHERE org_id = $1
         AND created_at >= $2::timestamptz
         AND created_at < $3::timestamptz`,
      [input.orgId, periodStart, periodEnd],
    );
    monthlyCallsUsed = Number(usageRes.rows[0]?.total_calls ?? 0);
    monthlyTriagesUsed = Number(usageRes.rows[0]?.doc_triages ?? 0);
  } catch (error) {
    if (isUndefinedApiKeysTableError(error)) {
      migrationPending = true;
    } else {
      throw error;
    }
  }

  if (monthlyCallsUsed + units > quota.monthlyCalls) {
    throw new QuotaExceededError(
      `Monthly API & MCP call quota reached (${monthlyCallsUsed}/${quota.monthlyCalls} on ${input.planTier} plan). Upgrade your workspace plan at ${API_UPGRADE_URL} for higher monthly limits.`,
      {
        metric: 'mcp_call',
        limit: quota.monthlyCalls,
        used: monthlyCallsUsed,
        plan: input.planTier,
      },
    );
  }

  if (input.metric === 'doc_triage' && monthlyTriagesUsed + units > quota.monthlyTriages) {
    throw new QuotaExceededError(
      `Monthly private document triage quota reached (${monthlyTriagesUsed}/${quota.monthlyTriages} on ${input.planTier} plan). Upgrade your workspace plan at ${API_UPGRADE_URL} for more monthly triages.`,
      {
        metric: 'doc_triage',
        limit: quota.monthlyTriages,
        used: monthlyTriagesUsed,
        plan: input.planTier,
      },
    );
  }

  return {
    monthlyCallsUsed,
    monthlyTriagesUsed,
    quota,
    migrationPending,
  };
}

export async function recordApiUsageEvent(
  query: DbQuery,
  input: {
    orgId: string;
    apiKeyId: string | null;
    routeOrTool: string;
    metric: ApiUsageMetric;
    units?: number;
  },
): Promise<boolean> {
  const units = Math.max(1, Math.floor(input.units ?? 1));
  try {
    await query(
      `INSERT INTO api_usage_events (org_id, api_key_id, route_or_tool, metric, units)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        input.orgId,
        input.apiKeyId,
        input.routeOrTool.trim().slice(0, 160),
        input.metric,
        units,
      ],
    );
    return true;
  } catch (error) {
    if (isUndefinedApiKeysTableError(error)) {
      return false;
    }
    throw error;
  }
}

export async function createOrgApiKey(
  query: DbQuery,
  input: CreateOrgApiKeyInput,
): Promise<{ apiKey: ApiKeyRecord; plaintextKey: string }> {
  if (!hasMinimumRole(input.actorRole, 'auditor')) {
    throw new AuthError(403, 'Auditor or owner role is required to create API keys.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.actorUserId)) {
    throw new ValidationError('Invalid organisation or user identifier.');
  }

  const nowMs = input.nowMs ?? Date.now();
  const name = validateApiKeyName(input.name);
  const role = assertApiKeyRole(input.role);
  const scopes = validateApiKeyScopes(role, input.scopes);
  const expiresAt = validateExpiresAt(input.expiresAt, nowMs);

  const effectivePlan = effectiveSubscriptionPlan({
    plan: input.plan,
    planStatus: input.planStatus,
  });
  const quota = API_PLAN_QUOTAS[effectivePlan];
  if (quota.maxKeys === 0) {
    throw new QuotaExceededError(
      `Your ${effectivePlan} plan does not include API keys. Upgrade to Practitioner, Team, or Enterprise at ${API_UPGRADE_URL}.`,
      { metric: 'api_keys', limit: 0, used: 0, plan: effectivePlan },
    );
  }

  try {
    if (quota.maxKeys !== null) {
      const countRes = await query<{ count: string }>(
        `SELECT COUNT(*) AS count
         FROM api_keys
         WHERE org_id = $1
           AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > $2::timestamptz)`,
        [input.orgId, new Date(nowMs).toISOString()],
      );
      const activeCount = Number(countRes.rows[0]?.count ?? 0);
      if (activeCount >= quota.maxKeys) {
        throw new QuotaExceededError(
          `Your ${effectivePlan} plan allows up to ${quota.maxKeys} active API ${quota.maxKeys === 1 ? 'key' : 'keys'}. Revoke an existing key or upgrade your workspace plan at ${API_UPGRADE_URL}.`,
          { metric: 'api_keys', limit: quota.maxKeys, used: activeCount, plan: effectivePlan },
        );
      }
    }

    const { plaintextKey, keyPrefix } = generateApiKey();
    const keyHash = await hashApiKey(plaintextKey);
    const nowIso = new Date(nowMs).toISOString();

    const insertedRes = await query<ApiKeyDbRow>(
      `INSERT INTO api_keys (
         org_id, created_by, name, key_prefix, key_hash, role, scopes, expires_at, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz)
       RETURNING id, org_id, created_by, name, key_prefix, role, scopes,
                 last_used_at, expires_at, revoked_at, created_at`,
      [
        input.orgId,
        input.actorUserId,
        name,
        keyPrefix,
        keyHash,
        role,
        scopes,
        expiresAt,
        nowIso,
      ],
    );

    return {
      apiKey: mapApiKeyRow(insertedRes.rows[0], input.actorEmail ?? null),
      plaintextKey,
    };
  } catch (error) {
    if (isUndefinedApiKeysTableError(error)) {
      throw new ConflictError(
        'API key storage is not yet provisioned on this database. Apply migration 0008_api_keys_and_usage.sql first.',
      );
    }
    throw error;
  }
}

export async function revokeOrgApiKey(
  query: DbQuery,
  input: {
    orgId: string;
    keyId: string;
    actorRole: OrgRole;
  },
): Promise<{ id: string; revokedAt: string } | null> {
  if (!hasMinimumRole(input.actorRole, 'auditor')) {
    throw new AuthError(403, 'Auditor or owner role is required to revoke API keys.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.keyId)) {
    return null;
  }

  try {
    const res = await query<{ id: string; revoked_at: string }>(
      `UPDATE api_keys
       SET revoked_at = COALESCE(revoked_at, now())
       WHERE id = $1 AND org_id = $2
       RETURNING id, revoked_at`,
      [input.keyId, input.orgId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      revokedAt: new Date(row.revoked_at).toISOString(),
    };
  } catch (error) {
    if (isUndefinedApiKeysTableError(error)) {
      return null;
    }
    throw error;
  }
}

export async function resolveBearerApiKey(
  query: DbQuery,
  rawToken: string,
  nowMs: number = Date.now(),
): Promise<ApiKeyAuthContext | null> {
  if (!rawToken || !rawToken.startsWith(API_KEY_PREFIX) || rawToken.length < 24) {
    return null;
  }

  const expectedHash = await hashApiKey(rawToken);

  let row: BearerLookupDbRow | undefined;
  try {
    const lookupRes = await query<BearerLookupDbRow>(
      `SELECT k.id, k.org_id, o.name AS org_name, k.created_by, k.name, k.key_prefix,
              k.key_hash, k.role, k.scopes, k.expires_at, k.revoked_at,
              o.plan, o.plan_status
       FROM api_keys k
       JOIN organisations o ON o.id = k.org_id
       WHERE k.key_hash = $1
       LIMIT 1`,
      [expectedHash],
    );
    row = lookupRes.rows[0];
  } catch (error) {
    if (isUndefinedApiKeysTableError(error)) {
      return null;
    }
    throw error;
  }

  if (!row) return null;
  if (!constantTimeEqualHex(row.key_hash, expectedHash)) return null;
  if (row.revoked_at !== null) return null;
  if (row.expires_at && new Date(row.expires_at).getTime() <= nowMs) return null;
  if (!isApiKeyRole(row.role)) {
    throw new AuthError(403, HUMAN_ATTESTATION_GUARDRAIL_MESSAGE);
  }

  const rawPlan: SubscriptionPlan = isSubscriptionPlanTier(row.plan) ? row.plan : 'free';
  const planTier = effectiveSubscriptionPlan({
    plan: rawPlan,
    planStatus: row.plan_status,
  });
  const scopes = Array.isArray(row.scopes)
    ? row.scopes.filter((scope): scope is ApiKeyScope => isApiKeyScope(scope))
    : [];

  try {
    await query(
      `UPDATE api_keys SET last_used_at = $3::timestamptz WHERE id = $1 AND org_id = $2`,
      [row.id, row.org_id, new Date(nowMs).toISOString()],
    );
  } catch (error) {
    if (!isUndefinedApiKeysTableError(error)) {
      throw error;
    }
  }

  return {
    keyId: row.id,
    orgId: row.org_id,
    orgName: row.org_name,
    createdBy: row.created_by,
    role: row.role,
    scopes,
    planTier,
    planStatus: row.plan_status,
    keyPrefix: row.key_prefix,
    keyName: row.name,
  };
}

export function assertBearerScope(
  auth: ApiKeyAuthContext,
  requiredScope: ApiKeyScope,
): void {
  if (!auth.scopes.includes(requiredScope)) {
    throw new AuthError(403, `API key is missing required scope "${requiredScope}".`);
  }
  if (WRITE_API_KEY_SCOPES.has(requiredScope) && auth.role !== 'contributor') {
    throw new AuthError(
      403,
      `Contributor API key role is required for scope "${requiredScope}".`,
    );
  }
}

export async function authenticateBearerRequest(
  request: Request,
  requiredScope?: ApiKeyScope | null,
  options: AuthenticateBearerOptions = {},
): Promise<ApiKeyAuthContext> {
  const rawToken = extractBearerToken(request);
  if (!rawToken || !rawToken.startsWith(API_KEY_PREFIX)) {
    throw new AuthError(401, 'Missing or invalid Bearer API key.');
  }

  const runWithQuery = async (query: DbQuery): Promise<ApiKeyAuthContext> => {
    const auth = await resolveBearerApiKey(query, rawToken, options.nowMs);
    if (!auth) {
      throw new AuthError(401, 'Invalid, expired, or revoked API key.');
    }
    if (requiredScope) {
      assertBearerScope(auth, requiredScope);
    }
    if (options.checkQuota !== false) {
      await assertOrgApiQuota(query, {
        orgId: auth.orgId,
        planTier: auth.planTier,
        metric: options.metric ?? 'mcp_call',
        units: options.units ?? 1,
        nowMs: options.nowMs,
      });
    } else if (API_PLAN_QUOTAS[auth.planTier].monthlyCalls <= 0) {
      throw new QuotaExceededError(
        `Your ${auth.planTier} plan does not include API or MCP access. Upgrade to Practitioner, Team, or Enterprise at ${API_UPGRADE_URL}.`,
        { metric: 'mcp_call', limit: 0, used: 0, plan: auth.planTier },
      );
    }
    return auth;
  };

  if (options.query) {
    return runWithQuery(options.query);
  }
  return withDb(runWithQuery);
}

function clientRateKey(ip: string): string {
  if (!ip.includes(':')) return `ip4:${ip}`;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const missing = ip.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  const groups = [
    ...headGroups,
    ...Array<string>(Math.max(missing, 0)).fill('0'),
    ...tailGroups,
  ];
  return `ip6:${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')}`;
}

export async function checkAuditApiRateLimit(
  request: Request,
  orgId: string,
  limiterOverride?: RateLimitBinding | null,
): Promise<NextResponse | null> {
  let limiter = limiterOverride;
  if (limiter === undefined) {
    const onWorkers =
      typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
    if (!onWorkers) return null;
    try {
      limiter = (getCloudflareContext().env as AuditRateLimitEnv).RATE_LIMIT_AUDIT_API ?? null;
    } catch {
      limiter = null;
    }
  }
  if (!limiter) return null;
  const keys = [`audit-api:org:${orgId}`];
  const ip = request.headers.get('cf-connecting-ip')?.trim();
  if (ip) keys.push(`audit-api:${clientRateKey(ip)}`);
  const results = await Promise.all(keys.map((key) => limiter.limit({ key })));
  if (results.every((result) => result.success)) return null;
  return NextResponse.json(
    { error: 'Too many requests. Wait a moment, then try again.' },
    { status: 429, headers: { 'Retry-After': '60' } },
  );
}
