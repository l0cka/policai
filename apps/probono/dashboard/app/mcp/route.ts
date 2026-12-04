import { NextResponse } from 'next/server';
import {
  MCP_CORS_HEADERS,
  PRACTITIONER_TOOL_DEFINITIONS,
  formatDeadlinesPayload,
  formatSignalsPayload,
  formatThisWeekPayload,
  parseDeadlinesParams,
  parseSectorParams,
  parseSignalsParams,
  parseThisWeekParams,
  searchSectorDirectory,
} from '../../lib/a2j-api';
import { sydneyCalendarDate } from '../../lib/au-date';
import { databaseConfigured, getPool } from '../../lib/db';
import { getDeadlineView, sydneyToday } from '../../lib/deadline-data';
import { TOOL_DEFINITION, TOOL_NAME } from '../../lib/first-contact';
import { lookup } from '../../lib/first-contact-data';
import { querySignals } from '../../lib/radar-data';
import { RATE_LIMITS, checkRateLimit } from '../../lib/rate-limit';
import { getWeeklyBrief } from '../../lib/this-week-data';

export const dynamic = 'force-dynamic';

const MAX_BODY = 16_384;
const PROTOCOL_VERSION = '2025-06-18';
const TOOLS = [TOOL_DEFINITION, ...PRACTITIONER_TOOL_DEFINITIONS];

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

function reply(id: Rpc['id'], result: unknown) {
  return NextResponse.json({ jsonrpc: '2.0', id: id ?? null, result }, { headers: MCP_CORS_HEADERS });
}

function fail(id: Rpc['id'], code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { headers: MCP_CORS_HEADERS });
}

function toolOk(id: Rpc['id'], result: unknown) {
  return reply(id, {
    content: [{ type: 'text', text: JSON.stringify(result) }],
    structuredContent: result,
  });
}

function toolError(id: Rpc['id'], message: string) {
  return reply(id, { isError: true, content: [{ type: 'text', text: message }] });
}

async function readCapped(request: Request): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MCP_CORS_HEADERS });
}

export async function POST(request: Request) {
  const limited = await checkRateLimit(request, RATE_LIMITS.mcp);
  if (limited) {
    for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) {
      limited.headers.set(key, value);
    }
    return limited;
  }
  let body: Rpc;
  try {
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return fail(null, -32600, 'Request too large');
    const text = await readCapped(request);
    if (text === null) return fail(null, -32600, 'Request too large');
    body = JSON.parse(text) as Rpc;
  } catch {
    return fail(null, -32700, 'Parse error');
  }
  if (!body || typeof body !== 'object' || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    return fail(body?.id, -32600, 'Invalid request');
  }
  if (body.id === undefined) return new NextResponse(null, { status: 202, headers: MCP_CORS_HEADERS });

  switch (body.method) {
    case 'initialize':
      return reply(body.id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'policai-a2j', version: '1.1.0' },
      });
    case 'ping':
      return reply(body.id, {});
    case 'tools/list':
      return reply(body.id, { tools: TOOLS });
    case 'tools/call': {
      const name = body.params?.name;
      const args = body.params?.arguments;

      if (name === TOOL_NAME) {
        const out = lookup(args);
        if ('error' in out) return toolError(body.id, out.error);
        return toolOk(body.id, out.result);
      }

      if (name === 'list_a2j_deadlines') {
        const parsed = parseDeadlinesParams(args);
        if ('error' in parsed) return toolError(body.id, parsed.error);
        try {
          const view = await getDeadlineView(parsed.params.closedDays);
          return toolOk(body.id, formatDeadlinesPayload(view, parsed.params, sydneyToday()));
        } catch {
          return toolError(body.id, 'Deadlines data is temporarily unavailable.');
        }
      }

      if (name === 'search_a2j_signals') {
        const parsed = parseSignalsParams(args);
        if ('error' in parsed) return toolError(body.id, parsed.error);
        try {
          const result = await querySignals({ ...parsed.params, filtered: false });
          return toolOk(body.id, formatSignalsPayload(result, parsed.params));
        } catch {
          return toolError(body.id, 'Signals data is temporarily unavailable.');
        }
      }

      if (name === 'get_a2j_this_week') {
        const parsed = parseThisWeekParams(args);
        if ('error' in parsed) return toolError(body.id, parsed.error);
        try {
          const now = new Date();
          const brief = await getWeeklyBrief(now, parsed.params);
          return toolOk(body.id, formatThisWeekPayload(brief, now, sydneyCalendarDate(now)));
        } catch {
          return toolError(body.id, 'Weekly brief data is temporarily unavailable.');
        }
      }

      if (name === 'search_a2j_sector') {
        const parsed = parseSectorParams(args);
        if ('error' in parsed) return toolError(body.id, parsed.error);
        if (parsed.params.monitored === undefined) {
          return toolOk(body.id, searchSectorDirectory(parsed.params));
        }
        if (!databaseConfigured()) {
          return toolError(body.id, 'Live source monitoring filter is unavailable without a database connection.');
        }
        try {
          const { rows } = await getPool().query<{ name: string; url: string }>(
            `SELECT name, url FROM sources WHERE active`,
          );
          return toolOk(body.id, searchSectorDirectory(parsed.params, rows));
        } catch {
          return toolError(body.id, 'Sector monitoring data is temporarily unavailable.');
        }
      }

      return fail(body.id, -32602, 'Unknown tool');
    }
    default:
      return fail(body.id, -32601, 'Method not found');
  }
}
