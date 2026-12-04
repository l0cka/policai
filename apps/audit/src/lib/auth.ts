import { randomBytes } from 'node:crypto';
import type { DbQuery } from './db';
import type { SubscriptionPlan } from './pricing';
import { hasMinimumRole, isOrgRole, type OrgRole } from './roles';
import { generateDownloadToken, hashToken } from './stripe';
import { ValidationError } from './errors';

export { hasMinimumRole, isOrgRole, type OrgRole };

export const SESSION_COOKIE_NAME = 'policai_audit_session';
export const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export interface AuthUser {
  id: string;
  email: string;
  displayName: string | null;
}

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  abn: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  plan: SubscriptionPlan;
  planStatus: string;
  billingInterval: 'month' | 'year' | null;
  seatLimit: number;
  role: OrgRole;
}

export interface SessionContext {
  sessionId: string;
  user: AuthUser;
  activeOrg: OrgSummary;
  role: OrgRole;
  orgs: OrgSummary[];
}

export class AuthError extends Error {
  readonly status: 401 | 403;

  constructor(status: 401 | 403, message: string) {
    super(message);
    this.status = status;
  }
}

export function assertOrgRole(
  ctx: SessionContext | null,
  minimum: OrgRole,
): asserts ctx is SessionContext {
  if (!ctx) {
    throw new AuthError(401, 'Sign in required.');
  }
  if (!hasMinimumRole(ctx.role, minimum)) {
    throw new AuthError(403, `Requires ${minimum} role or higher.`);
  }
}

export function normalizeEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ValidationError('A valid work email address is required.');
  }
  return email;
}

export function sanitizeRedirectPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(raw)) {
    return '/workspaces';
  }
  return raw;
}

export function slugifyOrgName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = randomBytes(3).toString('hex');
  return `${base || 'workspace'}-${suffix}`;
}

export function buildSessionCookie(token: string, expiresAt: Date): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${expiresAt.toUTCString()}`,
  ];
  if (process.env.NODE_ENV === 'production') {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookie(): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (process.env.NODE_ENV === 'production') {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function readSessionTokenFromCookieHeader(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    if (key === SESSION_COOKIE_NAME) {
      const value = trimmed.slice(eqIndex + 1).trim();
      if (!value) return null;
      try {
        return decodeURIComponent(value);
      } catch {
        return null;
      }
    }
  }
  return null;
}

export const MAGIC_LINKS_PER_EMAIL_PER_HOUR = 5;

/**
 * Issues a sign-in link, or returns null when the address already had
 * MAGIC_LINKS_PER_EMAIL_PER_HOUR links in the past hour. Run it in a
 * transaction: the advisory lock serialises concurrent requests for one address.
 */
export async function createMagicLink(
  query: DbQuery,
  input: {
    email: string;
    orgName?: string | null;
    redirectTo?: string | null;
    nowMs?: number;
  },
): Promise<{ token: string; email: string; expiresAt: string } | null> {
  const email = normalizeEmail(input.email);
  await query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`magic-link:${email}`]);
  const recent = await query<{ count: number }>(
    `SELECT count(*)::int AS count
     FROM magic_link_tokens
     WHERE email = $1 AND created_at > now() - interval '1 hour'`,
    [email],
  );
  if ((recent.rows[0]?.count ?? 0) >= MAGIC_LINKS_PER_EMAIL_PER_HOUR) return null;

  const token = generateDownloadToken();
  const tokenHash = hashToken(token);
  const nowMs = input.nowMs ?? Date.now();
  const expiresAt = new Date(nowMs + MAGIC_LINK_TTL_MS).toISOString();
  const orgName = input.orgName?.trim().slice(0, 120) || null;
  const redirectTo = sanitizeRedirectPath(input.redirectTo);

  await query(
    `INSERT INTO magic_link_tokens (token_hash, email, org_name, redirect_to, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [tokenHash, email, orgName, redirectTo, expiresAt],
  );

  return { token, email, expiresAt };
}

export async function peekMagicLink(
  query: DbQuery,
  input: { token: string; nowMs?: number },
): Promise<{
  email: string;
  orgName: string | null;
  redirectTo: string;
} | null> {
  if (!input.token || input.token.length < 20) return null;
  const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
  const tokenHash = hashToken(input.token);

  const found = await query<{
    email: string;
    org_name: string | null;
    redirect_to: string;
  }>(
    `SELECT email, org_name, redirect_to
     FROM magic_link_tokens
     WHERE token_hash = $1
       AND consumed_at IS NULL
       AND expires_at > $2`,
    [tokenHash, nowIso],
  );

  const row = found.rows[0];
  if (!row) return null;
  return {
    email: row.email,
    orgName: row.org_name,
    redirectTo: sanitizeRedirectPath(row.redirect_to),
  };
}

export async function consumeMagicLink(
  query: DbQuery,
  input: { token: string; nowMs?: number },
): Promise<{
  sessionToken: string;
  expiresAt: Date;
  user: AuthUser;
  activeOrgId: string;
  redirectTo: string;
} | null> {
  if (!input.token || input.token.length < 20) return null;
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tokenHash = hashToken(input.token);

  const consumed = await query<{
    email: string;
    org_name: string | null;
    redirect_to: string;
  }>(
    `UPDATE magic_link_tokens
     SET consumed_at = $2
     WHERE token_hash = $1
       AND consumed_at IS NULL
       AND expires_at > $2
     RETURNING email, org_name, redirect_to`,
    [tokenHash, nowIso],
  );

  const row = consumed.rows[0];
  if (!row) return null;

  const userRes = await query<{
    id: string;
    email: string;
    display_name: string | null;
  }>(
    `INSERT INTO users (email)
     VALUES ($1)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id, email, display_name`,
    [row.email],
  );
  const userRow = userRes.rows[0];

  const pendingInvites = await query<{
    id: string;
    org_id: string;
    role: OrgRole;
  }>(
    `SELECT id, org_id, role
     FROM org_invitations
     WHERE lower(email) = $1
       AND accepted_at IS NULL
       AND expires_at > $2`,
    [row.email, nowIso],
  );

  let activeOrgId: string | null = null;
  for (const invite of pendingInvites.rows) {
    await query(
      `INSERT INTO memberships (org_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (org_id, user_id) DO NOTHING`,
      [invite.org_id, userRow.id, invite.role],
    );
    await query(`UPDATE org_invitations SET accepted_at = $2 WHERE id = $1`, [
      invite.id,
      nowIso,
    ]);
    activeOrgId ??= invite.org_id;
  }

  const existingMemberships = await query<{ org_id: string }>(
    `SELECT org_id FROM memberships WHERE user_id = $1 ORDER BY created_at ASC`,
    [userRow.id],
  );

  if (existingMemberships.rows.length > 0) {
    activeOrgId ??= existingMemberships.rows[0].org_id;
  } else {
    const defaultName =
      row.org_name ||
      `${row.email.split('@')[0].replace(/[._-]+/g, ' ')} Workspace`;
    const orgRes = await query<{ id: string }>(
      `INSERT INTO organisations (name, slug, plan, plan_status, seat_limit)
       VALUES ($1, $2, 'free', 'active', 1)
       RETURNING id`,
      [defaultName, slugifyOrgName(defaultName)],
    );
    activeOrgId = orgRes.rows[0].id;
    await query(
      `INSERT INTO memberships (org_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
      [activeOrgId, userRow.id],
    );
  }

  const sessionToken = generateDownloadToken();
  const sessionTokenHash = hashToken(sessionToken);
  const expiresAt = new Date(nowMs + SESSION_TTL_MS);

  await query(
    `INSERT INTO sessions (user_id, active_org_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [userRow.id, activeOrgId, sessionTokenHash, expiresAt.toISOString()],
  );

  return {
    sessionToken,
    expiresAt,
    user: {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
    },
    activeOrgId,
    redirectTo: sanitizeRedirectPath(row.redirect_to),
  };
}

export async function getSessionContext(
  query: DbQuery,
  rawSessionToken: string | null,
  nowMs: number = Date.now(),
): Promise<SessionContext | null> {
  if (!rawSessionToken || rawSessionToken.length < 20) return null;
  const tokenHash = hashToken(rawSessionToken);
  const nowIso = new Date(nowMs).toISOString();

  const sessionRes = await query<{
    session_id: string;
    user_id: string;
    email: string;
    display_name: string | null;
    active_org_id: string | null;
  }>(
    `SELECT s.id AS session_id, u.id AS user_id, u.email, u.display_name, s.active_org_id
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > $2`,
    [tokenHash, nowIso],
  );
  const session = sessionRes.rows[0];
  if (!session) return null;

  const membershipsRes = await query<{
    id: string;
    name: string;
    slug: string;
    abn: string | null;
    stripe_customer_id: string | null;
    stripe_subscription_id: string | null;
    plan: SubscriptionPlan;
    plan_status: string;
    billing_interval: 'month' | 'year' | null;
    seat_limit: number;
    role: OrgRole;
  }>(
    `SELECT o.id, o.name, o.slug, o.abn, o.stripe_customer_id, o.stripe_subscription_id,
            o.plan, o.plan_status, o.billing_interval, o.seat_limit, m.role
     FROM memberships m
     JOIN organisations o ON o.id = m.org_id
     WHERE m.user_id = $1
     ORDER BY m.created_at ASC`,
    [session.user_id],
  );

  if (membershipsRes.rows.length === 0) return null;

  const orgs: OrgSummary[] = membershipsRes.rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    abn: row.abn,
    stripeCustomerId: row.stripe_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    plan: row.plan,
    planStatus: row.plan_status,
    billingInterval: row.billing_interval,
    seatLimit: row.seat_limit,
    role: row.role,
  }));

  const activeOrg =
    orgs.find((org) => org.id === session.active_org_id) ?? orgs[0];

  return {
    sessionId: session.session_id,
    user: {
      id: session.user_id,
      email: session.email,
      displayName: session.display_name,
    },
    activeOrg,
    role: activeOrg.role,
    orgs,
  };
}

export async function deleteSessionByToken(
  query: DbQuery,
  rawSessionToken: string | null,
): Promise<void> {
  if (!rawSessionToken || rawSessionToken.length < 20) return;
  await query(`DELETE FROM sessions WHERE token_hash = $1`, [
    hashToken(rawSessionToken),
  ]);
}
