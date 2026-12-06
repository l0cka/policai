import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Link from 'next/link';
import { StatusPill } from './policy-indicators';
import { CourtsBrowser } from './courts-browser';
import { PolicyDetailTabs } from '@/app/policies/[id]/policy-detail-tabs';
import type { Jurisdiction, Policy, PublicCourtRequirement } from '@/types';

function policy({
  id,
  title,
  jurisdiction,
  agency,
  tags,
  date,
}: {
  id: string;
  title: string;
  jurisdiction: Jurisdiction;
  agency: string;
  tags: string[];
  date: string;
}): Policy {
  const sourceUrl = `https://example.gov.au/${id}`;
  return {
    id,
    title,
    description: `${title} description`,
    jurisdiction,
    type: 'practice_note',
    status: 'active',
    effectiveDate: date,
    dates: [{ type: 'issued', date, precision: 'day', primary: true }],
    agencies: [agency],
    sourceUrl,
    content: `${title} details`,
    aiSummary: `${title} overview`,
    tags,
    themes: ['courts-tribunals'],
    createdAt: date,
    updatedAt: date,
    lastReviewedAt: date,
    verification: {
      status: 'verified',
      source: { url: sourceUrl },
      checkedAt: date,
    },
  };
}

const policies = [
  policy({
    id: 'judicial-guidance',
    title: 'Guidelines for judicial officers',
    jurisdiction: 'vic',
    agency: 'Supreme Court of Victoria',
    tags: ['courts', 'judicial officers', 'guidelines'],
    date: '2026-06-05',
  }),
  policy({
    id: 'litigant-guidance',
    title: 'Information for self-represented litigants',
    jurisdiction: 'sa',
    agency: 'Courts Administration Authority of South Australia',
    tags: ['courts', 'self-represented litigants', 'guidance'],
    date: '2025-05-01',
  }),
];

const requirements: PublicCourtRequirement[] = [
  {
    id: 'judicial-guidance-4a',
    policyId: 'judicial-guidance',
    actor: 'Judicial officers',
    modality: 'must_not',
    action: 'Use generative AI to formulate reasons.',
    conditions: [],
    exceptions: [],
    topics: ['reasons'],
    source: {
      url: 'https://example.gov.au/judicial-guidance',
      contentHash: 'a'.repeat(64),
      locator: 'paragraph 4',
      quote:
        'Judicial officers must not use generative AI to formulate reasons.',
    },
    extraction: {
      method: 'manual',
      extractedAt: '2026-08-26T00:00:00Z',
      extractedBy: 'Editor',
    },
    verification: {
      status: 'verified',
      reviewedAt: '2026-08-26T01:00:00Z',
      reviewedBy: 'Reviewer',
    },
    policy: policies[0],
  },
];

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: () => ({ matches: true }),
  });
});

function serveDetails(list: unknown[]) {
  const fetchMock = vi.fn(async () => Response.json({ requirements: list }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  window.history.replaceState({}, '', '/courts');
  serveDetails([]);
});
afterEach(() => vi.unstubAllGlobals());

describe('CourtsBrowser', () => {
  it('preserves the literal search query all rather than treating it as a filter default', () => {
    render(<CourtsBrowser policies={policies} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'all' } });
    expect(screen.getByRole('searchbox')).toHaveValue('all');
    expect(new URLSearchParams(window.location.search).get('q')).toBe('all');
  });
  it('names each section heading with its count as separate words', () => {
    render(<CourtsBrowser policies={[...policies, { ...policies[0], id: 'second-vic' }]} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Victoria 2' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'South Australia 1' })).toBeInTheDocument();
  });
  it('clears the search and both filters from one control, keeping the sort', () => {
    window.history.replaceState({}, '', '/courts?q=judicial&jurisdiction=vic&audience=judicial&sort=newest');
    render(<CourtsBrowser policies={policies} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(window.location.search).toBe('?sort=newest');
    expect(document.activeElement).toBe(document.getElementById('filter-results'));
    expect(screen.getByText('2 of 2 instruments')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });
  it('counts the same judicial audience it filters from published actors', () => {
    const untagged = { ...policies[0], tags: ['courts'] };
    render(<CourtsBrowser policies={[untagged]} requirements={requirements} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by audience' }), { target: { value: 'judicial' } });
    expect(screen.getByText('1 of 1 instruments')).toBeInTheDocument();
    expect(screen.getByText('for judicial officers').parentElement).toHaveTextContent('1');
  });
  it('restores saved scroll only after the URL state has been rendered', async () => {
    window.history.replaceState({ courtsScroll: 650 }, '', '/courts?jurisdiction=vic&expanded=judicial-guidance');
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const height = vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(2000);
    const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    render(<CourtsBrowser policies={policies} />);
    expect(screen.getByRole('link', { name: 'View full record' })).toBeInTheDocument();
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ top: 650, behavior: 'instant' }));
    scroll.mockRestore();
    rects.mockRestore();
    height.mockRestore();
    vi.unstubAllGlobals();
  });
  it('saves scroll on the research history entry before opening full record', () => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 650 });
    render(<CourtsBrowser policies={policies} />);
    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    const link = screen.getByRole('link', { name: 'View full record' });
    link.addEventListener('click', event => event.preventDefault());
    fireEvent.click(link);
    expect(window.history.state.courtsScroll).toBe(650);
  });
  it('shows the individual source check date without claiming new review', () => {
    render(<CourtsBrowser policies={policies} />);
    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    expect(screen.getByText(/Record source checked: 5 June 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Collection freshness is not a new editorial review/)).toBeInTheDocument();
  });
  it('explains jurisdiction coverage rather than implying no applicable law', () => {
    render(<CourtsBrowser policies={policies} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by jurisdiction' }), { target: { value: 'tas' } });
    expect(screen.getByText('No currently verified instruments')).toBeInTheDocument();
    expect(screen.getByText(/withheld until their official source evidence is current/)).toBeInTheDocument();
  });
  it('qualifies future commencement in Courts, the register and detail', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-22T02:00:00Z'));
    try {
      const future = { ...policies[0], dates: [{ type: 'effective' as const, date: '2026-10-20', precision: 'day' as const, primary: true }] };
      const view = render(<CourtsBrowser policies={[future]} />);
      expect(screen.getByText('Not yet in effect')).toBeInTheDocument();
      view.unmount();
      const pill = render(<StatusPill status="active" dates={future.dates} />);
      expect(screen.getByText('Not yet in effect')).toBeInTheDocument();
      pill.unmount();
      render(<PolicyDetailTabs policy={future} />);
      expect(screen.getAllByText('Not yet in effect')).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });
  it('exposes disclosure state and associates the controlled panel', () => {
    render(<CourtsBrowser policies={policies} requirements={requirements} />);
    const button = screen.getByRole('button', { name: /Guidelines for judicial officers/ });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(button.getAttribute('aria-controls')!)).not.toBeVisible();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(button.getAttribute('aria-controls')!)).toBeVisible();
  });
  it('restores filters, sort and expanded instrument when returning to the URL', () => {
    const view = render(<CourtsBrowser policies={policies} requirements={requirements} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by jurisdiction' }), { target: { value: 'vic' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort guidance' }), { target: { value: 'newest' } });
    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    view.unmount();
    render(<CourtsBrowser policies={policies} requirements={requirements} />);
    expect(screen.getByRole('combobox', { name: 'Filter by jurisdiction' })).toHaveValue('vic');
    expect(screen.getByRole('combobox', { name: 'Sort guidance' })).toHaveValue('newest');
    expect(screen.getByRole('link', { name: /Source document/ })).toBeInTheDocument();
  });
  it('carries structured requirements and exceptions into the full record', () => {
    render(<PolicyDetailTabs policy={policies[0]} courtRequirements={[{ ...requirements[0], exceptions: ['Only with prior leave.'] }]} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Key requirements' }));
    expect(screen.getByText('Verified requirements (1)')).toBeInTheDocument();
    expect(screen.getByText('Exception: Only with prior leave.')).toBeInTheDocument();
    expect(screen.getByText('paragraph 4')).toBeInTheDocument();
  });
  it.each(['affidavit', 'confidentiality', 'prior leave', 'paragraph 4'])('finds structured requirement topic %s', async (query) => {
    const detailed = { ...requirements[0], action: 'Prepare an affidavit.', conditions: ['confidentiality'], exceptions: ['prior leave'] };
    serveDetails([detailed]);
    render(<CourtsBrowser policies={policies} requirements={[detailed]} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search court guidance' }), { target: { value: query } });
    expect(await screen.findByText('1 of 2 instruments')).toBeInTheDocument();
  });
  it('fetches requirement text only once a note opens or a search starts', async () => {
    const fetchMock = serveDetails([requirements[0]]);
    render(<CourtsBrowser policies={policies} requirements={requirements} />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/Use generative AI to formulate reasons/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    expect(await screen.findByText('Use generative AI to formulate reasons.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/courts/requirements.json');
  });
  it('points to the full record when the requirement text cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    render(<CourtsBrowser policies={policies} requirements={requirements} />);
    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
  });
  it('retries the requirement fetch from the error state and recovers the list', async () => {
    let attempt = 0;
    const fetchMock = vi.fn(async () => {
      attempt += 1;
      return attempt === 1 ? new Response('', { status: 500 }) : Response.json({ requirements: [requirements[0]] });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<CourtsBrowser policies={policies} requirements={requirements} />);
    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Use generative AI to formulate reasons.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
  });
  it('shows material exceptions beside the lead rule, outside the quotation', async () => {
    const detailed = { ...requirements[0], exceptions: ['Only with prior leave and confidentiality safeguards.'] };
    serveDetails([detailed]);
    render(<CourtsBrowser policies={policies} requirements={[detailed]} />);
    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    expect(await screen.findByText(/Exception: Only with prior leave and confidentiality safeguards/)).toBeInTheDocument();
  });
  it('includes mixed practitioner audiences from public requirements, not non-lawyers', () => {
    const mixed = { ...requirements[0], actor: 'Legal practitioners and unrepresented parties' };
    render(<CourtsBrowser policies={policies} requirements={[mixed]} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by audience' }), { target: { value: 'profession' } });
    expect(screen.getByText('Guidelines for judicial officers')).toBeInTheDocument();
    expect(screen.queryByText('Information for self-represented litigants')).not.toBeInTheDocument();
  });
  it('filters by audience and keeps the official source reachable', async () => {
    serveDetails(requirements);
    render(<CourtsBrowser policies={policies} requirements={requirements} />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by audience' }), {
      target: { value: 'judicial' },
    });

    expect(screen.getByText('1 of 2 instruments')).toBeInTheDocument();
    expect(screen.getByText('jurisdictions').parentElement).toHaveTextContent('2');
    expect(screen.getByText('Guidelines for judicial officers')).toBeInTheDocument();
    expect(screen.queryByText('Information for self-represented litigants')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    expect(screen.getByRole('link', { name: /Source document/ })).toHaveAttribute(
      'href',
      'https://example.gov.au/judicial-guidance',
    );
    expect(await screen.findByText('Verified requirements (1)')).toBeInTheDocument();
    expect(
      screen.getByText('Use generative AI to formulate reasons.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Judicial officers must not/)).toHaveTextContent(
      'Judicial officers must not use generative AI to formulate reasons.',
    );
    expect(screen.getByText('paragraph 4')).toBeInTheDocument();
  });

  it('surfaces court-focused analysis and accordion related / citing links', () => {
    render(
      <CourtsBrowser
        policies={policies}
        analysis={
          <section aria-labelledby="court-analysis">
            <h2 id="court-analysis">Court-focused analysis</h2>
            <Link href="/analysis/courts-and-tribunals-ai-rules">
              How Australian courts and tribunals govern the use of AI
            </Link>
          </section>
        }
        analysesByPolicy={{
          'judicial-guidance': [
            {
              slug: 'courts-and-tribunals-ai-rules',
              title: 'How Australian courts and tribunals govern the use of AI',
              type: 'explainer',
              publishedAt: '2026-10-17',
              summary: 'There is no single national rule.',
              courtCiteCount: 1,
            },
          ],
        }}
        relatedByPolicy={{
          'judicial-guidance': [
            {
              id: 'litigant-guidance',
              title: 'Information for self-represented litigants',
              jurisdiction: 'sa',
              type: 'practice_note',
              sharedThemes: ['Courts and tribunals'],
            },
          ],
        }}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Court-focused analysis' })).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'How Australian courts and tribunals govern the use of AI',
      }),
    ).toHaveAttribute('href', '/analysis/courts-and-tribunals-ai-rules');

    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    expect(screen.getByText('Related instruments')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Information for self-represented litigants' }),
    ).toHaveAttribute('href', '/policies/litigant-guidance');
    expect(screen.getByRole('link', { name: 'All related on the full record' })).toHaveAttribute(
      'href',
      '/policies/judicial-guidance',
    );
    expect(screen.getByText('Analysis citing this record')).toBeInTheDocument();
  });

  it('suggests recovery chips for each single-filter removal that regrows results, biggest first', async () => {
    const recoveryFixtures = [
      policy({ id: 'vic-judicial', title: 'Judicial officers: AI guidance', jurisdiction: 'vic', agency: 'Supreme Court of Victoria', tags: ['courts', 'judicial officers'], date: '2026-06-05' }),
      policy({ id: 'vic-litigant', title: 'Assistance for unrepresented court users', jurisdiction: 'vic', agency: 'County Court of Victoria', tags: ['courts', 'access to justice'], date: '2026-06-01' }),
      policy({ id: 'sa-litigant', title: 'Information for self-represented litigants', jurisdiction: 'sa', agency: 'Courts Administration Authority of South Australia', tags: ['courts', 'self-represented litigants'], date: '2025-05-01' }),
      policy({ id: 'nsw-litigant', title: 'Help for self-represented people', jurisdiction: 'nsw', agency: 'NSW Civil and Administrative Tribunal', tags: ['courts', 'self-represented litigants'], date: '2026-03-03' }),
    ];
    window.history.replaceState({}, '', '/courts?q=guidance&jurisdiction=vic&audience=self-represented');
    render(<CourtsBrowser policies={recoveryFixtures} />);
    expect(await screen.findByText(/No items match "guidance"/)).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Recover instruments by removing a filter' });
    const chips = Array.from(group.querySelectorAll('button'));
    expect(chips.map((chip) => chip.textContent)).toEqual([
      'Show all audiences (1 instrument)',
      'Clear search (1 instrument)',
    ]);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });
  it('clicking a recovery chip clears only that filter and shows the recovered instruments', async () => {
    const recoveryFixtures = [
      policy({ id: 'vic-judicial', title: 'Judicial officers: AI guidance', jurisdiction: 'vic', agency: 'Supreme Court of Victoria', tags: ['courts', 'judicial officers'], date: '2026-06-05' }),
      policy({ id: 'vic-litigant', title: 'Assistance for unrepresented court users', jurisdiction: 'vic', agency: 'County Court of Victoria', tags: ['courts', 'access to justice'], date: '2026-06-01' }),
      policy({ id: 'sa-litigant', title: 'Information for self-represented litigants', jurisdiction: 'sa', agency: 'Courts Administration Authority of South Australia', tags: ['courts', 'self-represented litigants'], date: '2025-05-01' }),
      policy({ id: 'nsw-litigant', title: 'Help for self-represented people', jurisdiction: 'nsw', agency: 'NSW Civil and Administrative Tribunal', tags: ['courts', 'self-represented litigants'], date: '2026-03-03' }),
    ];
    window.history.replaceState({}, '', '/courts?q=guidance&jurisdiction=vic&audience=self-represented');
    render(<CourtsBrowser policies={recoveryFixtures} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show all audiences (1 instrument)' }));
    expect(window.location.search).toBe('?q=guidance&jurisdiction=vic');
    expect(document.activeElement).toBe(document.getElementById('filter-results'));
    expect(screen.getByText('1 of 4 instruments')).toBeInTheDocument();
    expect(screen.getByText('Judicial officers: AI guidance')).toBeInTheDocument();
    expect(screen.queryByText('Information for self-represented litigants')).not.toBeInTheDocument();
    expect(screen.queryByText('Help for self-represented people')).not.toBeInTheDocument();
    expect(screen.queryByText('Assistance for unrepresented court users')).not.toBeInTheDocument();
  });
  it('keeps only the empty state when no single filter removal recovers an instrument', async () => {
    const recoveryFixtures = [
      policy({ id: 'vic-judicial', title: 'Judicial officers: AI guidelines', jurisdiction: 'vic', agency: 'Supreme Court of Victoria', tags: ['courts', 'judicial officers', 'guidelines'], date: '2026-06-05' }),
      policy({ id: 'vic-litigant', title: 'Assistance for unrepresented court users', jurisdiction: 'vic', agency: 'County Court of Victoria', tags: ['courts', 'access to justice', 'guidance'], date: '2026-06-01' }),
      policy({ id: 'sa-litigant', title: 'Information for self-represented litigants', jurisdiction: 'sa', agency: 'Courts Administration Authority of South Australia', tags: ['courts', 'self-represented litigants', 'guidance'], date: '2025-05-01' }),
    ];
    window.history.replaceState({}, '', '/courts?q=zzz&jurisdiction=sa&audience=judicial');
    render(<CourtsBrowser policies={recoveryFixtures} />);
    expect(await screen.findByText('No results found')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Recover instruments by removing a filter' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });
  it('does not offer recovery chips with only one active filter', async () => {
    window.history.replaceState({}, '', '/courts?q=zzz');
    render(<CourtsBrowser policies={policies} />);
    expect(await screen.findByText('No results found')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Recover instruments by removing a filter' })).not.toBeInTheDocument();
  });
  it('passes active jurisdiction to Audit CTA, links per-court pack, and offers A2J resources for self-represented audience', () => {
    render(<CourtsBrowser policies={policies} requirements={requirements} />);
    expect(
      screen.getByRole('link', { name: /Open Court AI Readiness Pack on Policai Audit/ }),
    ).toHaveAttribute('href', 'https://audit.policai.org/pack?pack=court');

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by jurisdiction' }), {
      target: { value: 'vic' },
    });
    expect(
      screen.getByRole('link', { name: /Open Court AI Readiness Pack on Policai Audit/ }),
    ).toHaveAttribute('href', 'https://audit.policai.org/pack?pack=court&j=vic');

    fireEvent.click(screen.getByRole('button', { name: /Guidelines for judicial officers/ }));
    expect(screen.getByRole('link', { name: /Include in Court Audit Pack/ })).toHaveAttribute(
      'href',
      'https://audit.policai.org/pack?pack=court&policies=judicial-guidance',
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by audience' }), {
      target: { value: 'self-represented' },
    });
    expect(
      screen.getByRole('link', { name: /Tech & justice radar on Policai A2J/ }),
    ).toHaveAttribute('href', 'https://a2j.policai.org/?stream=tech_justice#radar-feed');
    expect(screen.getByRole('link', { name: /A2J sector directory/ })).toHaveAttribute(
      'href',
      'https://a2j.policai.org/sector',
    );
  });
});
