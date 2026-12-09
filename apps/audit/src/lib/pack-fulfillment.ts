import type { AuditCatalog, PackScopeParams } from './catalog';
import type { DbQuery } from './db';
import { buildAuditPackDocument, type AuditPackDocument } from './export-pack';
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

export type PaidPackLookupResult =
  | { status: 'not_found' }
  | {
      status: 'expired';
      packKind: PackScopeParams['packKind'];
      createdAt: string;
      expiresAt: string;
    }
  | {
      status: 'ok';
      document: AuditPackDocument;
      packKind: PackScopeParams['packKind'];
      purchaserEmail: string;
      createdAt: string;
      expiresAt: string;
      creditPromoCode: string | null;
      creditExpiresAt: string;
    };

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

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
  const themes = splitMetadata(metadata.themes);
  return {
    packKind,
    audiences: splitMetadata(metadata.audiences),
    jurisdictions: splitMetadata(metadata.jurisdictions),
    policyIds: splitMetadata(metadata.policy_ids),
    ...(themes.length > 0 ? { themes } : {}),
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
  const expiresAt = new Date(nowMs + NINETY_DAYS_MS).toISOString();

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

export async function getPaidPackByToken(
  query: DbQuery,
  rawToken: string,
  nowMs: number = Date.now(),
): Promise<PaidPackLookupResult> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 20) {
    return { status: 'not_found' };
  }

  const tokenHash = hashToken(trimmed);
  const result = await query<{
    purchaser_email: string;
    pack_kind: PackScopeParams['packKind'];
    scope_params: PackScopeParams;
    expires_at: string;
    created_at: string;
    credit_promo_code: string | null;
    payload: AuditCatalog;
  }>(
    `SELECT p.purchaser_email, p.pack_kind, p.scope_params, p.expires_at,
            p.created_at, p.credit_promo_code, s.payload
     FROM paid_audit_packs p
     JOIN catalog_snapshots s ON s.catalog_version = p.catalog_version
     WHERE p.download_token_hash = $1`,
    [tokenHash],
  );

  const row = result.rows[0];
  if (!row) {
    return { status: 'not_found' };
  }

  const createdAtDate = new Date(row.created_at);
  const expiresAtDate = new Date(row.expires_at);
  const createdAt = createdAtDate.toISOString();
  const expiresAt = expiresAtDate.toISOString();

  if (expiresAtDate.getTime() < nowMs) {
    return {
      status: 'expired',
      packKind: row.pack_kind,
      createdAt,
      expiresAt,
    };
  }

  const creditExpiresAt = new Date(createdAtDate.getTime() + THIRTY_DAYS_MS).toISOString();
  const document = buildAuditPackDocument({
    catalog: row.payload,
    scope: row.scope_params,
    preparedFor: row.purchaser_email,
    generatedAt: createdAt,
  });

  return {
    status: 'ok',
    document,
    packKind: row.pack_kind,
    purchaserEmail: row.purchaser_email,
    createdAt,
    expiresAt,
    creditPromoCode: row.credit_promo_code ?? null,
    creditExpiresAt,
  };
}
