import type { AuditCatalog, PackScopeParams } from './catalog';
import type { DbQuery } from './db';
import { isPackKind } from './pricing';
import { derivePackDownloadToken, hashToken } from './stripe';

export interface PaidSessionDetails {
  sessionId: string;
  purchaserEmail: string;
  metadata: Record<string, unknown>;
}

export interface FulfillPackResult {
  created: boolean;
  token: string | null;
  packKind: PackScopeParams['packKind'];
  purchaserEmail: string;
}

function splitMetadata(value: unknown): string[] {
  if (typeof value !== 'string' || !value.trim()) return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseSessionScope(metadata: Record<string, unknown>): PackScopeParams {
  const packKind = isPackKind(metadata.pack_kind)
    ? metadata.pack_kind
    : 'organisation_pack';
  return {
    packKind,
    audiences: splitMetadata(metadata.audiences),
    jurisdictions: splitMetadata(metadata.jurisdictions),
    policyIds: splitMetadata(metadata.policy_ids),
  };
}

export async function fulfillPaidCheckoutSession(input: {
  query: DbQuery;
  session: PaidSessionDetails;
  catalog: AuditCatalog;
  tokenSecret: string;
  nowMs?: number;
}): Promise<FulfillPackResult> {
  const scopeParams = parseSessionScope(input.session.metadata);
  await input.query(
    `INSERT INTO catalog_snapshots (catalog_version, generated_at, policy_count, obligation_count, payload)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (catalog_version) DO NOTHING`,
    [
      input.catalog.catalogVersion,
      input.catalog.generatedAt,
      input.catalog.policies.length,
      input.catalog.obligations.length,
      JSON.stringify(input.catalog),
    ],
  );

  const token = derivePackDownloadToken(input.session.sessionId, input.tokenSecret);
  const tokenHash = hashToken(token);
  const nowMs = input.nowMs ?? Date.now();
  const expiresAt = new Date(nowMs + 90 * 24 * 60 * 60 * 1000).toISOString();

  const inserted = await input.query<{ download_token_hash: string }>(
    `INSERT INTO paid_audit_packs (
       purchaser_email,
       stripe_checkout_session_id,
       pack_kind,
       scope_params,
       catalog_version,
       download_token_hash,
       expires_at
     )
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
     ON CONFLICT (stripe_checkout_session_id) DO NOTHING
     RETURNING download_token_hash`,
    [
      input.session.purchaserEmail,
      input.session.sessionId,
      scopeParams.packKind,
      JSON.stringify(scopeParams),
      input.catalog.catalogVersion,
      tokenHash,
      expiresAt,
    ],
  );

  if ((inserted.rowCount ?? 0) > 0) {
    return {
      created: true,
      token,
      packKind: scopeParams.packKind,
      purchaserEmail: input.session.purchaserEmail,
    };
  }

  const existing = await input.query<{ download_token_hash: string }>(
    `SELECT download_token_hash
     FROM paid_audit_packs
     WHERE stripe_checkout_session_id = $1`,
    [input.session.sessionId],
  );
  const storedHash = existing.rows[0]?.download_token_hash;
  return {
    created: false,
    token: storedHash === tokenHash ? token : null,
    packKind: scopeParams.packKind,
    purchaserEmail: input.session.purchaserEmail,
  };
}
