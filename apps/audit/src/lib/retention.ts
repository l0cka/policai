import type { DbQuery } from './db';

export interface RetentionPurgeResult {
  magicLinkTokens: number;
  sessions: number;
  orgInvitations: number;
  paidAuditPacks: number;
}

export async function purgeExpiredRecords(query: DbQuery): Promise<RetentionPurgeResult> {
  const magicLinks = await query(
    `DELETE FROM magic_link_tokens WHERE expires_at < now() - interval '24 hours'`,
  );
  const sessions = await query(
    `DELETE FROM sessions WHERE expires_at < now() - interval '24 hours'`,
  );
  const invitations = await query(
    `DELETE FROM org_invitations WHERE expires_at < now() - interval '7 days'`,
  );
  const packs = await query(
    `DELETE FROM paid_audit_packs WHERE expires_at < now() - interval '30 days'`,
  );
  return {
    magicLinkTokens: magicLinks.rowCount ?? 0,
    sessions: sessions.rowCount ?? 0,
    orgInvitations: invitations.rowCount ?? 0,
    paidAuditPacks: packs.rowCount ?? 0,
  };
}
