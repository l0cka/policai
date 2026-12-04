import type { OrgRole } from './auth';
import { isOrgRole, normalizeEmail } from './auth';
import { effectiveSeatLimit } from './billing';
import type { DbQuery } from './db';
import type { SubscriptionPlan } from './pricing';
import { generateDownloadToken, hashToken } from './stripe';
import { ConflictError, ValidationError } from './errors';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface OrgMemberSummary {
  userId: string;
  email: string;
  displayName: string | null;
  role: OrgRole;
  createdAt: string;
}

export interface OrgInviteSummary {
  id: string;
  email: string;
  role: OrgRole;
  expiresAt: string;
  createdAt: string;
}

export async function listOrgMembersAndInvites(
  query: DbQuery,
  orgId: string,
  nowMs: number = Date.now(),
): Promise<{ members: OrgMemberSummary[]; invites: OrgInviteSummary[] }> {
  const membersRes = await query<{
    user_id: string;
    email: string;
    display_name: string | null;
    role: OrgRole;
    created_at: string;
  }>(
    `SELECT m.user_id, u.email, u.display_name, m.role, m.created_at
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.org_id = $1
     ORDER BY m.created_at ASC`,
    [orgId],
  );

  const invitesRes = await query<{
    id: string;
    email: string;
    role: OrgRole;
    expires_at: string;
    created_at: string;
  }>(
    `SELECT id, email, role, expires_at, created_at
     FROM org_invitations
     WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > $2
     ORDER BY created_at DESC`,
    [orgId, new Date(nowMs).toISOString()],
  );

  return {
    members: membersRes.rows.map((row) => ({
      userId: row.user_id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      createdAt: new Date(row.created_at).toISOString(),
    })),
    invites: invitesRes.rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role,
      expiresAt: new Date(row.expires_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
    })),
  };
}

export async function createOrgInvitation(
  query: DbQuery,
  input: {
    orgId: string;
    invitedBy: string;
    email: string;
    role: OrgRole;
    seatLimit: number;
    plan?: SubscriptionPlan;
    planStatus?: string | null;
    nowMs?: number;
  },
): Promise<{ inviteId: string; token: string; email: string; role: OrgRole; expiresAt: string }> {
  const email = normalizeEmail(input.email);
  if (!isOrgRole(input.role)) {
    throw new ValidationError('Invalid member role.');
  }

  const effectiveLimit =
    input.plan !== undefined || input.planStatus !== undefined
      ? effectiveSeatLimit({
          plan: input.plan ?? (input.seatLimit > 1 ? 'team' : 'free'),
          planStatus: input.planStatus ?? 'active',
          seatLimit: input.seatLimit,
        })
      : input.seatLimit;

  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const existingMember = await query<{ user_id: string }>(
    `SELECT m.user_id
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.org_id = $1 AND lower(u.email) = $2`,
    [input.orgId, email],
  );
  if (existingMember.rows.length > 0) {
    throw new ConflictError('That email address is already a member of this workspace.');
  }

  const seatCounts = await query<{ count: string }>(
    `SELECT (
       (SELECT COUNT(*) FROM memberships WHERE org_id = $1) +
       (SELECT COUNT(*) FROM org_invitations WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > $2)
     ) AS count`,
    [input.orgId, nowIso],
  );
  if (Number(seatCounts.rows[0]?.count ?? 0) >= effectiveLimit) {
    throw new ConflictError(
      `Seat limit (${effectiveLimit}) reached. Upgrade to Team (10 seats) or Enterprise to add more members.`,
    );
  }

  const token = generateDownloadToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(nowMs + INVITE_TTL_MS).toISOString();

  const inserted = await query<{ id: string }>(
    `INSERT INTO org_invitations (org_id, email, role, token_hash, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [input.orgId, email, input.role, tokenHash, input.invitedBy, expiresAt],
  );

  return {
    inviteId: inserted.rows[0].id,
    token,
    email,
    role: input.role,
    expiresAt,
  };
}
