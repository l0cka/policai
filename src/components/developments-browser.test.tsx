import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Development } from '@/types';
import { DevelopmentsBrowser } from '@/components/developments-browser';

function development(id: string, title: string): Development {
  return {
    id,
    title,
    url: `https://example.gov.au/${id}`,
    sourceId: `${id}-source`,
    sourceName: 'Example source',
    jurisdiction: 'federal',
    detectedAt: '2026-09-20T00:00:00.000Z',
    relevanceScore: 0.6,
    classification: 'heuristic',
    assessment: { method: 'heuristic', assessedAt: '2026-09-20T00:00:00.000Z' },
    verification: { status: 'needs_review', source: { url: `https://example.gov.au/${id}` } },
    status: 'detected',
  } as Development;
}

function verifiedDevelopment(id: string, title: string): Development {
  return {
    ...development(id, title),
    verification: { status: 'verified', source: { url: `https://example.gov.au/${id}` } },
  } as Development;
}

function renderBrowser(
  items: Development[],
  streamById: Record<string, 'consultation' | 'court' | 'regulator' | 'government'> = {},
) {
  return render(<DevelopmentsBrowser developments={items} streamById={streamById} />);
}

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it('hydrates search, jurisdiction and stream filters from the URL on load', () => {
  window.history.replaceState(
    null,
    '',
    '/developments?q=senate&jurisdiction=federal&stream=consultation',
  );

  renderBrowser(
    [
      development('dev-a', 'Senate opens inquiry into AI'),
      development('dev-b', 'Court practice note issued'),
    ],
    { 'dev-a': 'consultation', 'dev-b': 'court' },
  );

  expect(screen.getByLabelText('Search developments')).toHaveValue('senate');
  expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('federal');
  expect(screen.getByLabelText('Filter by stream')).toHaveValue('consultation');
  expect(screen.getByText('Senate opens inquiry into AI')).toBeInTheDocument();
  expect(screen.queryByText('Court practice note issued')).not.toBeInTheDocument();
  expect(screen.getByText('1 of 2 developments')).toBeInTheDocument();
});

it('falls back to unfiltered state when URL filter values are unknown', () => {
  window.history.replaceState(
    null,
    '',
    '/developments?jurisdiction=zzz&stream=bogus&view=sideways',
  );

  renderBrowser([verifiedDevelopment('dev-a', 'Senate opens inquiry into AI')], {
    'dev-a': 'consultation',
  });

  expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('all');
  expect(screen.getByLabelText('Filter by stream')).toHaveValue('all');
  expect(screen.getByRole('tab', { name: /Confirmed/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(screen.getByText('1 of 1 developments')).toBeInTheDocument();
});

it('writes chosen filters to the URL, keeps unrelated fields, and removes them on clear', () => {
  window.history.replaceState(null, '', '/developments?utm_source=share');

  renderBrowser(
    [
      development('dev-a', 'Senate opens inquiry into AI'),
      development('dev-b', 'Court practice note issued'),
    ],
    { 'dev-a': 'consultation', 'dev-b': 'court' },
  );

  fireEvent.change(screen.getByLabelText('Filter by stream'), {
    target: { value: 'court' },
  });
  expect(new URLSearchParams(window.location.search).get('stream')).toBe('court');
  expect(new URLSearchParams(window.location.search).get('utm_source')).toBe(
    'share',
  );

  fireEvent.change(screen.getByLabelText('Search developments'), {
    target: { value: 'practice' },
  });
  const params = new URLSearchParams(window.location.search);
  expect(params.get('stream')).toBe('court');
  expect(params.get('q')).toBe('practice');

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(window.location.search).toBe('?utm_source=share');
  expect(document.activeElement).toBe(document.getElementById('filter-results'));
  expect(screen.getByLabelText('Search developments')).toHaveValue('');
  expect(screen.getByLabelText('Filter by stream')).toHaveValue('all');
  expect(screen.getByText('2 of 2 developments')).toBeInTheDocument();
});

it('re-syncs the filters when the browser navigates back or forward', () => {
  window.history.replaceState(null, '', '/developments?jurisdiction=federal');

  renderBrowser(
    [
      { ...development('dev-nsw', 'NSW inquiry'), jurisdiction: 'nsw' } as Development,
      development('dev-fed', 'Federal guidance'),
    ],
  );

  expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('federal');
  expect(screen.getByText('1 of 2 developments')).toBeInTheDocument();

  act(() => {
    window.history.pushState(null, '', '/developments?jurisdiction=nsw');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('nsw');
  expect(screen.getByText('NSW inquiry')).toBeInTheDocument();
  expect(screen.queryByText('Federal guidance')).not.toBeInTheDocument();
});

it('keeps the view parameter off the URL on the default tab and writes it otherwise', () => {
  renderBrowser([
    verifiedDevelopment('dev-ver-1', 'Confirmed update'),
    development('dev-radar-1', 'Radar lead'),
  ]);

  expect(window.location.search).toBe('');

  fireEvent.click(screen.getByRole('tab', { name: /Collector radar/ }));
  expect(new URLSearchParams(window.location.search).get('view')).toBe('radar');

  fireEvent.click(screen.getByRole('tab', { name: /Confirmed/ }));
  expect(window.location.search).toBe('');
});

it('preserves Next.js history state when writing filters', () => {
  renderBrowser([development('dev-a', 'Senate opens inquiry into AI')]);

  window.history.replaceState({ nextId__: 'k', scroll: true }, '', '/developments');
  fireEvent.change(screen.getByLabelText('Filter by stream'), {
    target: { value: 'consultation' },
  });
  expect(window.history.state).toEqual({ nextId__: 'k', scroll: true });
});

it('filters the feed by stream and shows the real stream label on each row', () => {
  renderBrowser(
    [
      development('inquiry', 'Senate opens inquiry into AI'),
      development('note', 'Federal Court issues GPN-AI practice note'),
    ],
    { inquiry: 'consultation', note: 'court' },
  );

  expect(screen.getByText('Senate opens inquiry into AI')).toBeInTheDocument();
  expect(screen.getByText('Federal Court issues GPN-AI practice note')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Filter by stream'), {
    target: { value: 'court' },
  });

  expect(screen.queryByText('Senate opens inquiry into AI')).not.toBeInTheDocument();
  expect(screen.getByText('Federal Court issues GPN-AI practice note')).toBeInTheDocument();
  expect(
    screen.getByRole('option', { name: 'Consultations and inquiries' }),
  ).toBeInTheDocument();
  expect(screen.getByText('1 of 2 developments')).toBeInTheDocument();
  expect(
    screen.getByText('Federal Court issues GPN-AI practice note').closest('article'),
  ).toHaveTextContent('Courts and tribunals');
});

it('surfaces the Atom feed, JSON API and weekly briefing link', () => {
  renderBrowser([development('inquiry', 'Senate opens inquiry into AI')]);

  expect(screen.getByRole('link', { name: 'weekly briefing' })).toHaveAttribute(
    'href',
    '/this-week',
  );
  expect(screen.getByRole('link', { name: 'developments feed' })).toHaveAttribute(
    'href',
    '/feed.xml',
  );
  expect(screen.getByRole('link', { name: 'JSON API' })).toHaveAttribute(
    'href',
    '/api/developments',
  );
});

it('separates Confirmed updates from Collector radar and supports ?view=radar deep-links', async () => {
  window.history.replaceState(null, '', '/developments?view=radar');

  renderBrowser(
    [
      verifiedDevelopment('dev-ver-1', 'Confirmed update'),
      development('dev-radar-1', 'Collector radar lead'),
    ],
    { 'dev-ver-1': 'government', 'dev-radar-1': 'regulator' },
  );

  await waitFor(() =>
    expect(screen.getByRole('tab', { name: /Collector radar/ })).toHaveAttribute(
      'aria-selected',
      'true',
    ),
  );
  expect(screen.getByText('Collector radar lead')).toBeInTheDocument();
  expect(screen.queryByText('Confirmed update')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: /Confirmed/ }));
  expect(screen.getByText('Confirmed update')).toBeInTheDocument();
  expect(window.location.search).toBe('');
});

it('keeps promoted items whose verification aged to stale inside Confirmed with a review-due label', () => {
  const stalePromoted: Development = {
    ...development('dev-stale-1', 'Older confirmed update'),
    status: 'promoted',
    verification: { status: 'stale', source: { url: 'https://example.gov.au/dev-stale-1' } },
  };
  renderBrowser(
    [stalePromoted, development('dev-radar-2', 'Unreviewed radar lead')],
    { 'dev-stale-1': 'government', 'dev-radar-2': 'regulator' },
  );

  expect(screen.getByRole('tab', { name: /Confirmed/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Older confirmed update').closest('article')).toHaveTextContent(
    'Review due',
  );
  expect(screen.queryByText('Unreviewed radar lead')).not.toBeInTheDocument();
});

it('ranks unconfirmed radar items by relevance before recency within the same month', () => {
  const olderHigh = {
    ...development('high', 'High relevance older lead'),
    relevanceScore: 0.65,
    detectedAt: '2026-09-01T00:00:00.000Z',
  };
  const newerLow = {
    ...development('low', 'Low relevance newer lead'),
    relevanceScore: 0.2,
    detectedAt: '2026-09-20T00:00:00.000Z',
  };
  renderBrowser([newerLow, olderHigh]);

  const titles = screen.getAllByRole('link').map((link) => link.textContent);
  const highIndex = titles.findIndex((text) => text?.includes('High relevance'));
  const lowIndex = titles.findIndex((text) => text?.includes('Low relevance'));
  expect(highIndex).toBeGreaterThanOrEqual(0);
  expect(lowIndex).toBeGreaterThanOrEqual(0);
  expect(highIndex).toBeLessThan(lowIndex);
});

it('keeps a newer month above an older month even when the older month has higher relevance', () => {
  const olderHigh = {
    ...development('old-high', 'Older month high relevance'),
    relevanceScore: 0.65,
    detectedAt: '2026-08-15T00:00:00.000Z',
  };
  const newerLow = {
    ...development('new-low', 'Newer month low relevance'),
    relevanceScore: 0.2,
    detectedAt: '2026-10-10T00:00:00.000Z',
  };
  renderBrowser([olderHigh, newerLow]);

  const months = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
  expect(months.indexOf('October 2026')).toBeGreaterThanOrEqual(0);
  expect(months.indexOf('August 2026')).toBeGreaterThanOrEqual(0);
  expect(months.indexOf('October 2026')).toBeLessThan(months.indexOf('August 2026'));

  const titles = screen.getAllByRole('link').map((link) => link.textContent);
  const newerIndex = titles.findIndex((text) => text?.includes('Newer month low relevance'));
  const olderIndex = titles.findIndex((text) => text?.includes('Older month high relevance'));
  expect(newerIndex).toBeLessThan(olderIndex);
});

it('explains an empty filter result and offers a reset', () => {
  renderBrowser([development('inquiry', 'Senate opens inquiry into AI')], {
    inquiry: 'consultation',
  });

  fireEvent.change(screen.getByLabelText('Filter by stream'), {
    target: { value: 'court' },
  });
  fireEvent.change(screen.getByLabelText('Search developments'), {
    target: { value: 'nothing here' },
  });

  expect(screen.getByRole('status')).toHaveTextContent('No matching developments');
  fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));

  expect(document.activeElement).toBe(document.getElementById('filter-results'));
  expect(screen.getByText('Senate opens inquiry into AI')).toBeInTheDocument();
  expect(screen.getByLabelText('Search developments')).toHaveValue('');
  expect(screen.getByLabelText('Filter by stream')).toHaveValue('all');
  expect(
    screen.queryByRole('button', { name: 'Clear search and filters' }),
  ).not.toBeInTheDocument();
});

it('ranks recovery chips by what a single filter removal would bring back', () => {
  window.history.replaceState(null, '', '/developments?q=senate&jurisdiction=nsw');

  renderBrowser([
    { ...development('dev-bridge', 'Harbour bridge review'), jurisdiction: 'nsw' } as Development,
    { ...development('dev-senate', 'Senate committee report'), jurisdiction: 'vic' } as Development,
    { ...development('dev-transport', 'Transport infrastructure plan'), jurisdiction: 'nsw' } as Development,
  ]);

  expect(screen.getByRole('status')).toHaveTextContent('No matching developments');
  const group = screen.getByRole('group', {
    name: 'Recover developments by removing a filter',
  });
  expect(within(group).getAllByRole('button').map((chip) => chip.textContent)).toEqual([
    'Clear search (2 developments)',
    'Show all jurisdictions (1 development)',
  ]);
});

it('recovers from a recovery chip by removing only that filter', () => {
  window.history.replaceState(null, '', '/developments?q=senate&jurisdiction=nsw');

  renderBrowser([
    { ...development('dev-bridge', 'Harbour bridge review'), jurisdiction: 'nsw' } as Development,
    { ...development('dev-senate', 'Senate committee report'), jurisdiction: 'vic' } as Development,
    { ...development('dev-transport', 'Transport infrastructure plan'), jurisdiction: 'nsw' } as Development,
  ]);

  fireEvent.click(screen.getByRole('button', { name: 'Clear search (2 developments)' }));

  expect(document.activeElement).toBe(document.getElementById('filter-results'));
  expect(screen.getByText('Harbour bridge review')).toBeInTheDocument();
  expect(screen.getByText('Transport infrastructure plan')).toBeInTheDocument();
  expect(screen.queryByText('Senate committee report')).not.toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get('q')).toBeNull();
  expect(new URLSearchParams(window.location.search).get('jurisdiction')).toBe('nsw');
  expect(screen.getByLabelText('Search developments')).toHaveValue('');
  expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('nsw');
});

it('counts recoveries against the active tab only', () => {
  window.history.replaceState(null, '', '/developments?q=senate&jurisdiction=federal');

  renderBrowser([
    verifiedDevelopment('dev-ver-1', 'Federal budget update'),
    development('dev-radar-1', 'Senate inquiry into AI'),
  ]);

  expect(
    screen.getByRole('button', { name: 'Clear search (1 development)' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Show all jurisdictions/ })).not.toBeInTheDocument();
});

it('shows no recovery chips when a single filter returns nothing', () => {
  window.history.replaceState(null, '', '/developments?q=senate');

  renderBrowser([development('dev-bridge', 'Harbour bridge review')]);

  expect(screen.getByRole('status')).toHaveTextContent('No matching developments');
  expect(
    screen.queryByRole('group', {
      name: 'Recover developments by removing a filter',
    }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Clear search and filters' })).toBeInTheDocument();
});

it('shows no recovery chips when no single removal recovers anything', () => {
  window.history.replaceState(null, '', '/developments?q=senate&jurisdiction=nsw');

  renderBrowser([
    { ...development('dev-qld', 'Queensland planning reform'), jurisdiction: 'qld' } as Development,
  ]);

  expect(screen.getByRole('status')).toHaveTextContent('No matching developments');
  expect(
    screen.queryByRole('group', {
      name: 'Recover developments by removing a filter',
    }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Clear search and filters' })).toBeInTheDocument();
});

it('gives each development an anchor id and a programmatically focusable row (#223)', () => {
  renderBrowser([development('dev-a-1x', 'Alpha item')]);

  const row = screen.getByText('Alpha item').closest('article');
  expect(row).toHaveAttribute('id', 'dev-a-1x');
  expect(row).toHaveAttribute('tabindex', '-1');
});

it('reveals an entry on load from the other tab and past active filters (#223)', async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  window.location.hash = '#dev-radar-1';

  renderBrowser(
    [verifiedDevelopment('dev-ver-1', 'Verified item'), development('dev-radar-1', 'Radar item')],
    { 'dev-ver-1': 'consultation', 'dev-radar-1': 'court' },
  );

  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
  expect(screen.getByText('Radar item').closest('article')).toHaveAttribute('id', 'dev-radar-1');
  expect(screen.queryByText('Verified item')).not.toBeInTheDocument();
  expect(scroll.mock.contexts[0]).toBe(document.getElementById('dev-radar-1'));
  expect(document.activeElement).toBe(document.getElementById('dev-radar-1'));
});

it('reveals a hidden entry on hashchange by clearing filters (#223)', () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  renderBrowser(
    [development('dev-one', 'Senate opens inquiry'), development('dev-two', 'Court practice note')],
    { 'dev-one': 'consultation', 'dev-two': 'court' },
  );

  fireEvent.change(screen.getByLabelText('Filter by stream'), { target: { value: 'court' } });
  fireEvent.change(screen.getByLabelText('Search developments'), { target: { value: 'practice' } });
  expect(screen.queryByText('Senate opens inquiry')).not.toBeInTheDocument();

  act(() => {
    window.location.hash = '#dev-one';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });

  expect(screen.getByText('Senate opens inquiry')).toBeInTheDocument();
  expect(screen.getByLabelText('Search developments')).toHaveValue('');
  expect(screen.getByLabelText('Filter by stream')).toHaveValue('all');
  expect(scroll.mock.contexts.at(-1)).toBe(document.getElementById('dev-one'));
  expect(document.activeElement).toBe(document.getElementById('dev-one'));
});

it('leaves the feed alone for an unknown hash', async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  window.location.hash = '#dev-missing';

  renderBrowser([development('dev-one', 'Senate opens inquiry')]);

  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(scroll).not.toHaveBeenCalled();
  expect(document.getElementById('dev-missing')).toBeNull();
  expect(document.activeElement).toBe(document.body);
});

it('parses query filters separately from an unknown hash', () => {
  window.history.replaceState(
    null,
    '',
    '/developments?q=senate&jurisdiction=federal&stream=consultation#dev-missing',
  );

  renderBrowser(
    [
      development('dev-a', 'Senate opens inquiry into AI'),
      development('dev-b', 'Court practice note issued'),
    ],
    { 'dev-a': 'consultation', 'dev-b': 'court' },
  );

  expect(screen.getByLabelText('Search developments')).toHaveValue('senate');
  expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('federal');
  expect(screen.getByLabelText('Filter by stream')).toHaveValue('consultation');
  expect(screen.getByText('Senate opens inquiry into AI')).toBeInTheDocument();
  expect(screen.queryByText('Court practice note issued')).not.toBeInTheDocument();
});

it('keeps a shared query and hash link filterable instead of dropping filters', () => {
  window.history.replaceState(null, '', '/developments?jurisdiction=federal#dev-missing');

  renderBrowser([verifiedDevelopment('dev-a', 'Senate opens inquiry into AI')], {
    'dev-a': 'consultation',
  });

  expect(screen.getByLabelText('Filter by jurisdiction')).toHaveValue('federal');
  expect(screen.getByText('1 of 1 developments')).toBeInTheDocument();
});

it('puts the title before the date and type in each row', () => {
  renderBrowser([development('dev-order-1', 'Order item')]);

  const row = screen.getByText('Order item').closest('article')!;
  const title = screen.getByRole('link', { name: /Order item/ });
  const date = row.querySelector('time')!;
  expect(title.compareDocumentPosition(date) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('moves between view tabs with arrows, Home and End and keeps one tab stop', () => {
  renderBrowser(
    [verifiedDevelopment('dev-ver-1', 'Confirmed update'), development('dev-radar-1', 'Radar lead')],
  );

  const confirmedTab = screen.getByRole('tab', { name: /Confirmed/ });
  const radarTab = screen.getByRole('tab', { name: /Collector radar/ });
  expect(confirmedTab).toHaveAttribute('tabindex', '0');
  expect(radarTab).toHaveAttribute('tabindex', '-1');

  fireEvent.keyDown(confirmedTab, { key: 'ArrowRight' });
  expect(radarTab).toHaveAttribute('aria-selected', 'true');
  expect(confirmedTab).toHaveAttribute('aria-selected', 'false');
  expect(confirmedTab).toHaveAttribute('tabindex', '-1');
  expect(radarTab).toHaveFocus();

  fireEvent.keyDown(radarTab, { key: 'ArrowRight' });
  expect(confirmedTab).toHaveAttribute('aria-selected', 'true');
  expect(confirmedTab).toHaveFocus();

  fireEvent.keyDown(confirmedTab, { key: 'End' });
  expect(radarTab).toHaveAttribute('aria-selected', 'true');

  fireEvent.keyDown(radarTab, { key: 'Home' });
  expect(confirmedTab).toHaveAttribute('aria-selected', 'true');
});

it('labels the active panel from the selected tab', () => {
  renderBrowser(
    [verifiedDevelopment('dev-ver-1', 'Confirmed update'), development('dev-radar-1', 'Radar lead')],
  );

  const confirmedTab = screen.getByRole('tab', { name: /Confirmed/ });
  const panel = screen.getByRole('tabpanel');
  expect(confirmedTab).toHaveAttribute('aria-controls', panel.id);
  expect(panel).toHaveAttribute('aria-labelledby', confirmedTab.id);

  fireEvent.click(screen.getByRole('tab', { name: /Collector radar/ }));
  const radarTab = screen.getByRole('tab', { name: /Collector radar/ });
  const radarPanel = screen.getByRole('tabpanel');
  expect(radarTab).toHaveAttribute('aria-controls', radarPanel.id);
  expect(radarPanel).toHaveAttribute('aria-labelledby', radarTab.id);
});

it('dates and groups a detection by its Sydney calendar day', () => {
  const lateSeptember = {
    ...development('late-september', 'Late September lead'),
    relevanceScore: 0.65,
    detectedAt: '2026-09-30T13:59:59.000Z',
  };
  const earlyOctober = {
    ...development('early-october', 'Early October lead'),
    relevanceScore: 0.2,
    detectedAt: '2026-09-30T14:00:00.000Z',
  };
  renderBrowser([lateSeptember, earlyOctober]);

  const dateOf = (title: string) =>
    screen.getByText(title).closest('article')!.querySelector('time')!.textContent;
  expect(dateOf('Late September lead')).toBe('30 Sep 2026');
  expect(dateOf('Early October lead')).toBe('1 Oct 2026');

  const months = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
  expect(months.filter((month) => /2026$/.test(month ?? ''))).toEqual([
    'October 2026',
    'September 2026',
  ]);
});
