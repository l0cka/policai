import { NextResponse } from 'next/server';
import type { AuditCatalog, PackScopeParams } from '@/lib/catalog';
import { withDb } from '@/lib/db';
import {
  buildAuditPackDocument,
  renderAuditPackCsv,
  renderAuditPackHtml,
  renderAuditPackJson,
  renderAuditPackMarkdown,
} from '@/lib/export-pack';
import { hashToken } from '@/lib/stripe';

interface PackRow {
  purchaser_email: string;
  pack_kind: PackScopeParams['packKind'];
  scope_params: PackScopeParams;
  expires_at: string;
  created_at: string;
  payload: AuditCatalog;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!token || token.length < 20) {
    return NextResponse.json({ error: 'Invalid pack token.' }, { status: 400 });
  }

  const format = new URL(request.url).searchParams.get('format') ?? 'html';
  if (!['html', 'csv', 'json', 'md'].includes(format)) {
    return NextResponse.json({ error: 'Unsupported format.' }, { status: 400 });
  }

  const tokenHash = hashToken(token);
  const row = await withDb(async (query) => {
    const result = await query<PackRow>(
      `SELECT p.purchaser_email, p.pack_kind, p.scope_params, p.expires_at, p.created_at, s.payload
       FROM paid_audit_packs p
       JOIN catalog_snapshots s ON s.catalog_version = p.catalog_version
       WHERE p.download_token_hash = $1`,
      [tokenHash],
    );
    return result.rows[0] ?? null;
  });

  if (!row) {
    return NextResponse.json({ error: 'Audit pack not found.' }, { status: 404 });
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'Download link has expired.' }, { status: 410 });
  }

  const doc = buildAuditPackDocument({
    catalog: row.payload,
    scope: row.scope_params,
    preparedFor: row.purchaser_email,
    generatedAt: new Date(row.created_at).toISOString(),
  });

  const filenameBase = `policai-${row.pack_kind}-${doc.catalogVersion.slice(0, 8)}`;

  if (format === 'csv') {
    return new NextResponse(renderAuditPackCsv(doc), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }
  if (format === 'json') {
    return new NextResponse(renderAuditPackJson(doc), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.json"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }
  if (format === 'md') {
    return new NextResponse(renderAuditPackMarkdown(doc), {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.md"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  return new NextResponse(renderAuditPackHtml(doc), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  });
}
