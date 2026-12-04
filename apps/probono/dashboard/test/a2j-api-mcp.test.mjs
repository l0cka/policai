import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDeadlinesPayload,
  formatSignalsPayload,
  formatThisWeekPayload,
  parseDeadlinesParams,
  parseSectorParams,
  parseSignalsParams,
  parseThisWeekParams,
  searchSectorDirectory,
  serializeSignalRow,
} from '../lib/a2j-api.ts';
import { splitWeeklyOpportunities } from '../lib/this-week-data.ts';
import { NOTICE } from '../lib/first-contact.ts';

async function rpc(body, headers = {}) {
  const { POST } = await import('../app/mcp/route.ts');
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const res = await POST(new Request('http://127.0.0.1/mcp', { method: 'POST', body: text, headers }));
  return {
    status: res.status,
    headers: res.headers,
    json: res.status === 202 ? null : await res.json(),
  };
}

describe('MCP server policai-a2j and CORS', () => {
  it('supports OPTIONS preflight and returns CORS headers on JSON-RPC replies', async () => {
    const { OPTIONS } = await import('../app/mcp/route.ts');
    const preflight = OPTIONS();
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
    assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /OPTIONS/);

    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    assert.equal(init.headers.get('access-control-allow-origin'), '*');
    assert.equal(init.json.result.serverInfo.name, 'policai-a2j');
  });

  it('lists find_first_contact first alongside all four practitioner tools', async () => {
    const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const names = list.json.result.tools.map((tool) => tool.name);
    assert.deepEqual(names, [
      'find_first_contact',
      'list_a2j_deadlines',
      'search_a2j_signals',
      'get_a2j_this_week',
      'search_a2j_sector',
    ]);
    for (const tool of list.json.result.tools) {
      assert.equal(tool.annotations.readOnlyHint, true);
    }
  });

  it('keeps find_first_contact fail-closed on unreviewed records', async () => {
    const call = await rpc({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'find_first_contact', arguments: { state: 'NSW', problem: 'general' } },
    });
    assert.equal(call.json.result.structuredContent.status, 'none_reviewed');
    assert.deepEqual(call.json.result.structuredContent.services, []);
    assert.equal(call.json.result.structuredContent.notice, NOTICE);
  });

  it('serves search_a2j_sector over static JSON without touching Postgres', async () => {
    const call = await rpc({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'search_a2j_sector', arguments: { category: 'clearinghouse' } },
    });
    assert.equal(call.json.result.isError, undefined);
    const data = call.json.result.structuredContent;
    assert.equal(data.monitoringEvaluated, false);
    const names = data.organisations.map((org) => org.name);
    assert.ok(names.includes('Justice Connect'));
    assert.ok(names.includes('Australian Pro Bono Centre'));
    assert.ok(names.includes('Law Access (Western Australia)'));
  });

  it('returns tool error on invalid arguments for new practitioner tools', async () => {
    for (const [name, args] of [
      ['list_a2j_deadlines', { status: 'bogus' }],
      ['search_a2j_signals', { stream: 'unknown' }],
      ['get_a2j_this_week', { deadlineLimit: 999 }],
      ['search_a2j_sector', { jurisdiction: 'XX' }],
    ]) {
      const res = await rpc({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name, arguments: args },
      });
      assert.equal(res.json.result.isError, true, name);
    }
  });
});

describe('REST API endpoints and payload formatters', () => {
  it('GET /api/sector serves static directory with zero Postgres hit when monitored omitted', async () => {
    const { GET } = await import('../app/api/sector/route.ts');
    const res = await GET(new Request('http://127.0.0.1/api/sector?category=clearinghouse&q=Justice'));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.monitoringEvaluated, false);
    assert.ok(body.organisations.some((org) => org.name === 'Justice Connect'));

    const bad = await GET(new Request('http://127.0.0.1/api/sector?tier=nope'));
    assert.equal(bad.status, 400);
  });

  it('GET /api/deadlines, /api/signals and /api/this-week reject bad query params with 400', async () => {
    const { GET: getDeadlines } = await import('../app/api/deadlines/route.ts');
    assert.equal((await getDeadlines(new Request('http://127.0.0.1/api/deadlines?status=bad'))).status, 400);
    assert.equal((await getDeadlines(new Request('http://127.0.0.1/api/deadlines?withinDays=0'))).status, 400);

    const { GET: getSignals } = await import('../app/api/signals/route.ts');
    assert.equal((await getSignals(new Request('http://127.0.0.1/api/signals?stream=invalid'))).status, 400);
    assert.equal((await getSignals(new Request('http://127.0.0.1/api/signals?limit=100'))).status, 400);

    const { GET: getThisWeek } = await import('../app/api/this-week/route.ts');
    assert.equal((await getThisWeek(new Request('http://127.0.0.1/api/this-week?signalLimit=0'))).status, 400);
  });

  it('respects sources.allow_excerpt in serialized signal rows', () => {
    const baseRow = {
      id: 42,
      title: 'Funding update',
      url: 'https://example.org/update',
      blurb: 'Short summary',
      excerpt: 'Protected verbatim text from source',
      stream: 'funding',
      opportunity: true,
      opportunity_open: true,
      opportunity_reason: 'Grant open',
      published_at: '2026-12-03T01:00:00Z',
      created_at: '2026-12-03T01:00:00Z',
      source_name: 'Restricted Source',
      closing_date: '2026-12-20',
    };
    const restricted = serializeSignalRow({ ...baseRow, allow_excerpt: false });
    assert.equal(restricted.excerpt, null);
    assert.equal(restricted.blurb, 'Short summary');
    assert.equal(restricted.closingDate, '2026-12-20');

    const allowed = serializeSignalRow({ ...baseRow, allow_excerpt: true });
    assert.equal(allowed.excerpt, 'Protected verbatim text from source');

    const parsed = parseSignalsParams({ q: 'grant', stream: 'funding', opportunity: 'true', limit: '10', page: '1' });
    assert.ok('params' in parsed);
    const payload = formatSignalsPayload(
      { rows: [{ ...baseRow, allow_excerpt: false }], pagination: { page: 1, pages: 1, limit: 10, total: 1 } },
      parsed.params,
    );
    assert.equal(payload.signals[0].excerpt, null);
  });

  it('filters closing deadlines by withinDays and preserves checkedOn and alsoReportedBy', () => {
    const view = {
      closing: [
        {
          key: '2026-12-10:1',
          itemId: 1,
          title: 'Urgent consultation',
          url: 'https://example.gov.au/consult',
          date: '2026-12-10',
          label: 'Submissions close',
          kind: 'action',
          precision: 'day',
          alsoReportedBy: [{ itemId: 2, title: 'Firm alert', url: 'https://firm.example/alert' }],
          secondary: [],
          checkedOn: '2026-12-03',
        },
        {
          key: '2027-02-01:3',
          itemId: 3,
          title: 'Later grant',
          url: 'https://example.gov.au/grant',
          date: '2027-02-01',
          label: 'Applications close',
          kind: 'action',
          precision: 'day',
          alsoReportedBy: [],
          secondary: [],
          checkedOn: null,
        },
      ],
      calendar: [],
      closed: [],
    };
    const parsed = parseDeadlinesParams({ status: 'closing', withinDays: 14 });
    assert.ok('params' in parsed);
    const payload = formatDeadlinesPayload(view, parsed.params, '2026-12-04');
    assert.equal(payload.items.length, 1);
    assert.equal(payload.items[0].daysUntil, 6);
    assert.equal(payload.items[0].checkedOn, '2026-12-03');
    assert.equal(payload.items[0].alsoReportedBy.length, 1);
  });

  it('splits weekly opportunities into closingSoon sorted soonest first and ongoing', () => {
    const rows = [
      {
        id: 1,
        title: 'Ongoing grant',
        url: 'https://example.org/1',
        blurb: null,
        excerpt: null,
        stream: 'funding',
        opportunity: true,
        opportunity_open: true,
        opportunity_reason: 'Rolling',
        published_at: '2026-12-01T00:00:00Z',
        created_at: '2026-12-01T00:00:00Z',
        source_name: 'Source A',
        closing_date: null,
      },
      {
        id: 2,
        title: 'Later close',
        url: 'https://example.org/2',
        blurb: null,
        excerpt: null,
        stream: 'funding',
        opportunity: true,
        opportunity_open: true,
        opportunity_reason: 'Round 2',
        published_at: '2026-12-02T00:00:00Z',
        created_at: '2026-12-02T00:00:00Z',
        source_name: 'Source B',
        closing_date: '2026-12-20',
      },
      {
        id: 3,
        title: 'Sooner close',
        url: 'https://example.org/3',
        blurb: null,
        excerpt: null,
        stream: 'funding',
        opportunity: true,
        opportunity_open: true,
        opportunity_reason: 'Round 1',
        published_at: '2026-12-01T00:00:00Z',
        created_at: '2026-12-01T00:00:00Z',
        source_name: 'Source C',
        closing_date: '2026-12-10',
      },
    ];
    const split = splitWeeklyOpportunities(rows);
    assert.deepEqual(split.closingSoon.map((r) => r.id), [3, 2]);
    assert.deepEqual(split.ongoing.map((r) => r.id), [1]);

    const parsed = parseThisWeekParams({ deadlineLimit: 5, signalLimit: 12 });
    assert.ok('params' in parsed);
    const payload = formatThisWeekPayload(
      {
        anchor: new Date('2026-12-04T02:00:00Z'),
        deadlines: [],
        opportunities: { rows, pagination: { total: 3 } },
        developments: [],
        totalDevelopments: 0,
      },
      new Date('2026-12-04T06:00:00Z'),
      '2026-12-04',
    );
    assert.equal(payload.opportunities.closingSoon.length, 2);
    assert.equal(payload.opportunities.ongoing.length, 1);
    assert.equal(payload.window.stale, false);
  });

  it('normalises sector jurisdiction case-insensitively and attaches location data', () => {
    const parsed = parseSectorParams({ jurisdiction: 'qld', q: 'LawRight' });
    assert.ok('params' in parsed);
    const out = searchSectorDirectory(parsed.params);
    assert.ok(out.total >= 1);
    assert.ok(out.organisations.every((org) => org.jurisdiction === 'QLD'));
    const lawRight = out.organisations.find((org) => org.name === 'LawRight');
    assert.ok(lawRight);
    assert.equal(lawRight.isClearinghouse, true);
    assert.equal(lawRight.location?.suburb, 'Brisbane');
  });
});
