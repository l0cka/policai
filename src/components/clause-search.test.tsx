import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClauseSearch } from './clause-search';

describe('ClauseSearch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('submits a clause query, renders pinpoint hits, and distinguishes licence tiers', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        success: true,
        mode: 'lexical',
        total: 2,
        data: [
          {
            chunkId: 'policy-open:0001:aaa11111',
            policyId: 'policy-open',
            policyTitle: 'Open Federal AI Framework',
            jurisdiction: 'federal',
            policyType: 'framework',
            legalForce: 'guidance',
            locator: 'Section 2',
            anchorSlug: 'section-2',
            headingPath: ['Part 1', 'Section 2'],
            clauseKind: 'obligation',
            reproductionTier: 'verbatim_full',
            licenceLabel: 'CC BY 4.0',
            excerpt: 'Agencies must publish an annual AI transparency statement.',
            text: 'Agencies must publish an annual AI transparency statement detailing deployed systems.',
            citation: 'DTA, Open Federal AI Framework (Framework, 2026), Section 2',
            sourceUrl: 'https://www.digital.gov.au/example',
            sourceContentHash: 'a'.repeat(64),
            chunkHash: '1'.repeat(64),
            score: 14,
          },
          {
            chunkId: 'policy-court:0001:bbb22222',
            policyId: 'policy-court',
            policyTitle: 'Supreme Court Practice Note SC Gen 23',
            jurisdiction: 'nsw',
            policyType: 'practice_note',
            legalForce: 'court_direction',
            locator: 'para 10',
            anchorSlug: 'para-10',
            headingPath: ['Affidavits'],
            clauseKind: 'prohibition',
            reproductionTier: 'pinpoint_excerpt',
            licenceLabel: 'All rights reserved',
            excerpt: 'Generative AI must not be used to generate affidavit content.',
            citation: 'Supreme Court of NSW, SC Gen 23 (Practice note, 2025), para 10',
            sourceUrl: 'https://supremecourt.nsw.gov.au/example',
            sourceContentHash: 'b'.repeat(64),
            chunkHash: '2'.repeat(64),
            score: 11,
          },
        ],
      }),
    );

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={12} />);

    fireEvent.change(screen.getByLabelText('Search Australian AI clauses and requirements'), {
      target: { value: 'affidavits' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search clauses' }));

    await waitFor(() => {
      expect(screen.getByText('2 matching clauses for "affidavits"')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/search/clauses?q=affidavits',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(screen.getByText('Open Federal AI Framework')).toHaveAttribute(
      'href',
      '/policies/policy-open#chunk-section-2',
    );
    expect(
      screen.getByText(
        'Agencies must publish an annual AI transparency statement detailing deployed systems.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Bounded pinpoint excerpt \(All rights reserved\)/),
    ).toBeInTheDocument();
    expect(screen.getByText('Pinpoint lexical')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Freeze these 2 instruments in an Audit Pack/ }),
    ).toHaveAttribute('href', 'https://audit.policai.org/pack?policies=policy-open,policy-court');
    expect(screen.getByRole('link', { name: /Search Policai A2J/ })).toHaveAttribute(
      'href',
      'https://a2j.policai.org/?q=affidavits#radar-feed',
    );
  });

  it('preserves Next.js history state when writing the search URL', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );
    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={12} />);
    window.history.replaceState({ nextId__: 'k', scroll: true }, '', '/search');

    fireEvent.change(screen.getByLabelText('Search Australian AI clauses and requirements'), {
      target: { value: 'affidavits' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search clauses' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(window.location.search).toContain('q=affidavits');
    expect(window.history.state).toEqual({ nextId__: 'k', scroll: true });

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(window.location.search).toBe('');
    expect(window.history.state).toEqual({ nextId__: 'k', scroll: true });
  });

  it('hides Copy link to this view on a fresh search page', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );
    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);
    expect(screen.queryByRole('button', { name: 'Copy link to this view' })).not.toBeInTheDocument();
  });

  it('offers Copy link to this view once the URL carries filters', async () => {
    window.history.replaceState(null, '', '/search?jurisdiction=nsw');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );
    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Copy link to this view' })).toBeInTheDocument();
    });
  });

  it('stages filters from a filter-only URL, prompts for a query, and focuses the search input', async () => {
    window.history.replaceState(null, '', '/search?jurisdiction=nsw&clauseKind=prohibition');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    await waitFor(() => {
      expect(
        screen.getByText('Enter a search term to search with the selected filters:'),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Jurisdiction: New South Wales')).toBeInTheDocument();
    expect(screen.getByText('Clause kind: Prohibition')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText('Search Australian AI clauses and requirements'),
    ).toHaveFocus();
  });

  it('runs the search with staged filters once a query is submitted and clears the prompt', async () => {
    window.history.replaceState(null, '', '/search?jurisdiction=nsw&clauseKind=prohibition');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        success: true,
        mode: 'lexical',
        total: 1,
        data: [
          {
            chunkId: 'policy-court:0001:ccc33333',
            policyId: 'policy-court',
            policyTitle: 'Supreme Court Practice Note SC Gen 23',
            jurisdiction: 'nsw',
            policyType: 'practice_note',
            legalForce: 'court_direction',
            locator: 'para 10',
            anchorSlug: 'para-10',
            headingPath: ['Affidavits'],
            clauseKind: 'prohibition',
            reproductionTier: 'pinpoint_excerpt',
            licenceLabel: 'All rights reserved',
            excerpt: 'Generative AI must not be used to generate affidavit content.',
            citation: 'Supreme Court of NSW, SC Gen 23 (Practice note, 2025), para 10',
            sourceUrl: 'https://supremecourt.nsw.gov.au/example',
            sourceContentHash: 'c'.repeat(64),
            chunkHash: '3'.repeat(64),
            score: 11,
          },
        ],
      }),
    );

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    await waitFor(() => {
      expect(
        screen.getByText('Enter a search term to search with the selected filters:'),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Search Australian AI clauses and requirements'), {
      target: { value: 'affidavits' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search clauses' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/search/clauses?q=affidavits&jurisdiction=nsw&clauseKind=prohibition',
        expect.objectContaining({ headers: { Accept: 'application/json' } }),
      );
    });
    expect(
      screen.queryByText('Enter a search term to search with the selected filters:'),
    ).not.toBeInTheDocument();
    expect(screen.getByText('1 matching clause for "affidavits"')).toBeInTheDocument();
    expect(screen.getByText('Supreme Court Practice Note SC Gen 23')).toBeInTheDocument();
  });

  it('syncs staged facet changes to the URL when no query is typed', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );
    window.history.replaceState({ nextId__: 'k' }, '', '/search');

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    fireEvent.change(screen.getByLabelText('Filter by jurisdiction'), {
      target: { value: 'nsw' },
    });
    expect(window.location.search).toContain('jurisdiction=nsw');
    expect(window.history.state).toEqual({ nextId__: 'k' });
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Filter by jurisdiction'), {
      target: { value: '' },
    });
    expect(window.location.search).toBe('');
  });

  it('re-syncs query and filters on popstate, aborting the in-flight fetch', async () => {
    let seenAbort = false;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      return new Promise<Response>((resolve, reject) => {
        const signal = (init as RequestInit | undefined)?.signal;
        if (signal) {
          if (signal.aborted) {
            seenAbort = true;
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          signal.addEventListener('abort', () => {
            seenAbort = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }
        resolve(Response.json({ success: true, mode: 'lexical', total: 0, data: [] }));
      });
    });

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    fireEvent.change(screen.getByLabelText('Search Australian AI clauses and requirements'), {
      target: { value: 'affidavits' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search clauses' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    window.history.replaceState(null, '', '/search?q=guardrails&jurisdiction=nsw');
    fireEvent.popState(window);

    await waitFor(() => {
      expect(seenAbort).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/search/clauses?q=guardrails&jurisdiction=nsw',
        expect.objectContaining({ headers: { Accept: 'application/json' } }),
      );
    });
    expect(screen.getByLabelText('Search Australian AI clauses and requirements')).toHaveValue('guardrails');
    expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('nsw');
  });

  it('clears results and restages staged facets on popstate to a filter-only URL', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    fireEvent.change(screen.getByLabelText('Search Australian AI clauses and requirements'), {
      target: { value: 'affidavits' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search clauses' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    window.history.replaceState(null, '', '/search?jurisdiction=nsw&clauseKind=prohibition');
    fireEvent.popState(window);

    await waitFor(() => {
      expect(
        screen.getByText('Enter a search term to search with the selected filters:'),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Jurisdiction: New South Wales')).toBeInTheDocument();
    expect(screen.getByText('Clause kind: Prohibition')).toBeInTheDocument();
    expect(screen.getByLabelText('Search Australian AI clauses and requirements')).toHaveValue('');
    expect(
      screen.getByLabelText('Search Australian AI clauses and requirements'),
    ).toHaveFocus();
  });

  it('ignores unknown enum values on hydration', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );
    window.history.replaceState(null, '', '/search?q=ai&type=bogus&jurisdiction=zz&legalForce=nope&clauseKind=weird');

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/search/clauses?q=ai',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('');
    expect(screen.getByLabelText('Filter by instrument type')).toHaveValue('');
    expect(screen.getByLabelText('Filter by legal force')).toHaveValue('');
    expect(screen.getByLabelText('Filter by clause kind')).toHaveValue('');
  });

  it('triggers a search when clicking a starter query chip', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        success: true,
        mode: 'hybrid',
        total: 0,
        data: [],
      }),
    );

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    fireEvent.click(screen.getByRole('button', { name: 'AI transparency statement' }));

    await waitFor(() => {
      expect(screen.getByText('No matching clauses')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/search/clauses?q=AI+transparency+statement',
      expect.any(Object),
    );
    expect(screen.getByText('Hybrid semantic + lexical')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Search Policai A2J/ })).toHaveAttribute(
      'href',
      'https://a2j.policai.org/?q=AI%20transparency%20statement#radar-feed',
    );
  });

  it('shows per-filter recovery chips on zero results and clears only the clicked filter', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );
    window.history.replaceState(
      null,
      '',
      '/search?q=affidavits&jurisdiction=nsw&clauseKind=prohibition',
    );

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    await waitFor(() => {
      expect(screen.getByText('No matching clauses')).toBeInTheDocument();
    });
    expect(
      screen.getByRole('group', { name: 'Recover clauses by removing a filter' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show all jurisdictions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show all clause kinds' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show all jurisdictions' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/search/clauses?q=affidavits&clauseKind=prohibition',
        expect.objectContaining({ headers: { Accept: 'application/json' } }),
      );
    });
    expect(window.location.search).toContain('q=affidavits');
    expect(window.location.search).toContain('clauseKind=prohibition');
    expect(window.location.search).not.toContain('jurisdiction=');
    expect(document.activeElement).toBe(document.getElementById('clause-results'));
  });

  it('shows no recovery chips when the zero-result search has no active filters', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, mode: 'lexical', total: 0, data: [] }),
    );

    render(<ClauseSearch indexedPolicyCount={101} manifestPolicyCount={0} />);

    fireEvent.change(screen.getByLabelText('Search Australian AI clauses and requirements'), {
      target: { value: 'affidavits' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search clauses' }));

    await waitFor(() => {
      expect(screen.getByText('No matching clauses')).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('group', { name: 'Recover clauses by removing a filter' }),
    ).not.toBeInTheDocument();
  });
});
