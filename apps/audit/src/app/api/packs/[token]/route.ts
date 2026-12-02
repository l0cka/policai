import { NextResponse } from 'next/server';
import { withDb } from '@/lib/db';
import {
  type ExportView,
  renderAuditPackCsv,
  renderAuditPackHtml,
  renderAuditPackJson,
  renderAuditPackMarkdown,
} from '@/lib/export-pack';
import { getPaidPackByToken } from '@/lib/pack-fulfillment';

const PACK_VIEWS = new Set<ExportView>(['full', 'summary']);
const BASE_SECURITY_HEADERS = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
};

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!token || token.length < 20) {
    return NextResponse.json(
      { error: 'Invalid pack token.' },
      { status: 400, headers: BASE_SECURITY_HEADERS },
    );
  }

  const url = new URL(request.url);
  const format = url.searchParams.get('format') ?? 'html';
  if (!['html', 'csv', 'json', 'md'].includes(format)) {
    return NextResponse.json(
      { error: 'Unsupported format.' },
      { status: 400, headers: BASE_SECURITY_HEADERS },
    );
  }

  const rawView = url.searchParams.get('view') ?? 'full';
  if (!PACK_VIEWS.has(rawView as ExportView)) {
    return NextResponse.json(
      { error: 'Unsupported view. Must be full or summary.' },
      { status: 400, headers: BASE_SECURITY_HEADERS },
    );
  }
  const view = rawView as ExportView;

  const lookup = await withDb((query) => getPaidPackByToken(query, token));

  if (lookup.status === 'not_found') {
    return NextResponse.json(
      { error: 'Audit pack not found.' },
      { status: 404, headers: BASE_SECURITY_HEADERS },
    );
  }
  if (lookup.status === 'expired') {
    return NextResponse.json(
      { error: 'Download link has expired.' },
      { status: 410, headers: BASE_SECURITY_HEADERS },
    );
  }

  const doc = lookup.document;
  const viewSuffix = view === 'full' ? '' : `-${view}`;
  const filenameBase = `policai-${lookup.packKind}${viewSuffix}-${doc.catalogVersion.slice(0, 8)}`;

  if (format === 'csv') {
    return new NextResponse(renderAuditPackCsv(doc, { view }), {
      headers: {
        ...BASE_SECURITY_HEADERS,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.csv"`,
      },
    });
  }
  if (format === 'json') {
    return new NextResponse(renderAuditPackJson(doc, { view }), {
      headers: {
        ...BASE_SECURITY_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.json"`,
      },
    });
  }
  if (format === 'md') {
    return new NextResponse(renderAuditPackMarkdown(doc, { view }), {
      headers: {
        ...BASE_SECURITY_HEADERS,
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filenameBase}.md"`,
      },
    });
  }

  return new NextResponse(renderAuditPackHtml(doc, { view }), {
    headers: {
      ...BASE_SECURITY_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}
