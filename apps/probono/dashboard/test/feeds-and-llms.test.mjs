import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeIcsText,
  foldIcsLine,
  renderDeadlinesIcs,
  renderSignalsAtom,
} from '../lib/feeds.ts';

describe('RFC 5545 deadlines.ics renderer', () => {
  it('renders valid VCALENDAR with CRLF, exclusive DTEND, escaping and folding', () => {
    const cards = [
      {
        key: '2026-12-15:10',
        itemId: 10,
        title: 'Access to Justice; Inquiry, Round 1 — Very Long Consultation Title For Folding Verification',
        url: 'https://consultations.ag.gov.au/inquiry',
        date: '2026-12-15',
        label: 'Submissions close',
        kind: 'action',
        precision: 'day',
        alsoReportedBy: [],
        secondary: [],
        checkedOn: '2026-12-03',
      },
      {
        key: '2027-01-01:11',
        itemId: 11,
        title: 'Year-only milestone',
        url: 'https://example.org/year',
        date: '2027-01-01',
        label: 'Expected in 2027',
        kind: 'milestone',
        precision: 'year',
        alsoReportedBy: [],
        secondary: [],
        checkedOn: null,
      },
    ];
    const ics = renderDeadlinesIcs(cards, new Date('2026-12-04T07:00:00Z'));
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.match(ics, /VERSION:2\.0\r\n/);
    assert.match(ics, /UID:deadline-10-20261215@a2j\.policai\.org\r\n/);
    assert.match(ics, /DTSTART;VALUE=DATE:20261215\r\n/);
    assert.match(ics, /DTEND;VALUE=DATE:20261216\r\n/);
    assert.doesNotMatch(ics, /Year-only milestone/);
    assert.match(ics, /Access to Justice\\; Inquiry\\, Round 1/);
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      assert.ok(encoder.encode(line).length <= 75, `Line exceeds 75 octets: ${line}`);
    }
  });

  it('escapes backslashes, semicolons, commas and newlines', () => {
    assert.equal(escapeIcsText('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne');
    const folded = foldIcsLine(`SUMMARY:${'x'.repeat(100)}`);
    assert.ok(folded.includes('\r\n '));
  });
});

describe('Atom feed.xml renderer', () => {
  it('escapes XML metacharacters and enforces sources.allow_excerpt', () => {
    const xml = renderSignalsAtom(
      [
        {
          id: 99,
          title: 'Legal Aid & <Reform> "Update"',
          url: 'https://example.org/item?a=1&b=2',
          blurb: null,
          excerpt: 'SECRET COPYRIGHTED EXCERPT',
          stream: 'law_reform',
          opportunity_open: false,
          opportunity_reason: null,
          published_at: '2026-12-04T01:00:00Z',
          created_at: '2026-12-04T01:00:00Z',
          source_name: 'Restricted <Publisher>',
          allow_excerpt: false,
          closing_date: null,
        },
        {
          id: 100,
          title: 'Open pro bono grant',
          url: 'https://example.org/grant',
          blurb: 'Grant summary',
          excerpt: 'Permitted excerpt',
          stream: 'funding',
          opportunity_open: true,
          opportunity_reason: 'Applications open for CLCs',
          published_at: '2026-12-04T02:00:00Z',
          created_at: '2026-12-04T02:00:00Z',
          source_name: 'Grant Source',
          allow_excerpt: true,
          closing_date: '2026-12-20',
        },
      ],
      new Date('2026-12-04T07:00:00Z'),
    );
    assert.match(xml, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
    assert.match(xml, /Legal Aid &amp; &lt;Reform&gt; &quot;Update&quot;/);
    assert.match(xml, /Restricted &lt;Publisher&gt;/);
    assert.doesNotMatch(xml, /SECRET COPYRIGHTED EXCERPT/);
    assert.match(xml, /<category term="Funding"\/>/);
    assert.match(xml, /<category term="Opportunity"\/>/);
    assert.match(xml, /Applications open for CLCs \(Closes 2026-12-20\)/);
  });
});

describe('GET /llms.txt', () => {
  it('documents A2J APIs, feeds, MCP tools and sister Policai sites', async () => {
    const { GET } = await import('../app/llms.txt/route.ts');
    const res = GET();
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/plain/);
    const text = await res.text();
    for (const token of [
      'https://a2j.policai.org/api/signals',
      'https://a2j.policai.org/api/deadlines',
      'https://a2j.policai.org/api/this-week',
      'https://a2j.policai.org/api/sector',
      'https://a2j.policai.org/feed.xml',
      'https://a2j.policai.org/deadlines.ics',
      'https://a2j.policai.org/mcp',
      'policai-a2j',
      'find_first_contact',
      'list_a2j_deadlines',
      'search_a2j_signals',
      'get_a2j_this_week',
      'search_a2j_sector',
      'https://policai.org/llms.txt',
      'https://audit.policai.org',
    ]) {
      assert.ok(text.includes(token), `llms.txt missing ${token}`);
    }
  });
});
