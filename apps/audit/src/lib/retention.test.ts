import { describe, expect, it, vi } from 'vitest';
import type { DbQuery } from './db';
import { purgeExpiredRecords } from './retention';

describe('purgeExpiredRecords', () => {
  it('deletes only rows past each retention window and reports the counts', async () => {
    const statements: string[] = [];
    const counts: Record<string, number> = {
      magic_link_tokens: 4,
      sessions: 3,
      org_invitations: 2,
      paid_audit_packs: 1,
    };
    const query: DbQuery = vi.fn(async (sql: string) => {
      statements.push(sql.replace(/\s+/g, ' ').trim());
      const table = Object.keys(counts).find((name) => sql.includes(`FROM ${name}`));
      return { rows: [], rowCount: table ? counts[table] : 0 } as never;
    });

    expect(await purgeExpiredRecords(query)).toEqual({
      magicLinkTokens: 4,
      sessions: 3,
      orgInvitations: 2,
      paidAuditPacks: 1,
    });
    expect(statements).toEqual([
      "DELETE FROM magic_link_tokens WHERE expires_at < now() - interval '24 hours'",
      "DELETE FROM sessions WHERE expires_at < now() - interval '24 hours'",
      "DELETE FROM org_invitations WHERE expires_at < now() - interval '7 days'",
      "DELETE FROM paid_audit_packs WHERE expires_at < now() - interval '30 days'",
    ]);
  });
});
