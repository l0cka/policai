import type { DbQuery } from './db';

export async function deleteWorkspace(
  query: DbQuery,
  orgId: string,
): Promise<{ deleted: boolean }> {
  await query(
    `DELETE FROM sessions
     WHERE user_id IN (SELECT user_id FROM memberships WHERE org_id = $1)`,
    [orgId],
  );
  const removed = await query(`DELETE FROM organisations WHERE id = $1`, [orgId]);
  return { deleted: (removed.rowCount ?? 0) > 0 };
}
