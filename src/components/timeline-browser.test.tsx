import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { TimelineBrowser } from '@/components/timeline-browser';

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: () => ({ matches: true }),
  });
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

type Events = Parameters<typeof TimelineBrowser>[0]['timelineData'];

const events = [
  {
    id: 'event-federal',
    date: '2026-03-02',
    title: 'Federal guidance published',
    description: 'A federal event.',
    type: 'policy_introduced',
    jurisdiction: 'federal',
    verification: { status: 'verified' },
  },
  {
    id: 'event-nsw',
    date: '2025-07-01',
    title: 'NSW framework amended',
    description: 'A New South Wales event.',
    type: 'policy_amended',
    jurisdiction: 'nsw',
    verification: { status: 'verified' },
  },
  {
    id: 'event-nsw-2026',
    date: '2026-01-15',
    title: 'NSW framework announced',
    description: 'A second New South Wales event.',
    type: 'announcement',
    jurisdiction: 'nsw',
    verification: { status: 'verified' },
  },
] as unknown as Events;

function renderTimeline() {
  render(<TimelineBrowser timelineData={events} policiesData={[]} />);
}

it('shows the full count and no clear control before a filter is chosen', () => {
  renderTimeline();
  expect(screen.getByText('3 of 3 events')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
});

it('narrows by jurisdiction and event type, then clears both at once', () => {
  renderTimeline();
  fireEvent.change(screen.getByRole('combobox', { name: 'Filter by jurisdiction' }), { target: { value: 'nsw' } });
  expect(screen.getByText('2 of 3 events')).toBeInTheDocument();
  expect(screen.queryByText('Federal guidance published')).not.toBeInTheDocument();

  fireEvent.change(screen.getByRole('combobox', { name: 'Filter by event type' }), { target: { value: 'policy_introduced' } });
  expect(screen.getByText('0 of 3 events')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(document.activeElement).toBe(document.getElementById('filter-results'));
  expect(screen.getByText('3 of 3 events')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Filter by jurisdiction' })).toHaveValue('all');
  expect(screen.getByRole('combobox', { name: 'Filter by event type' })).toHaveValue('all');
  expect(screen.getByText('Federal guidance published')).toBeInTheDocument();
});

it('lists only the years present in the data, newest first', () => {
  renderTimeline();
  const yearSelect = screen.getByRole('combobox', { name: 'Filter by year' });
  expect(within(yearSelect).getAllByRole('option').map((option) => option.textContent)).toEqual([
    'All years',
    '2026',
    '2025',
  ]);
});

it('narrows by year and combines it with the other filters', () => {
  renderTimeline();
  fireEvent.change(screen.getByRole('combobox', { name: 'Filter by year' }), { target: { value: '2025' } });
  expect(screen.getByText('1 of 3 events')).toBeInTheDocument();
  expect(screen.getByText('NSW framework amended')).toBeInTheDocument();
  expect(screen.queryByText('Federal guidance published')).not.toBeInTheDocument();

  fireEvent.change(screen.getByRole('combobox', { name: 'Filter by jurisdiction' }), { target: { value: 'federal' } });
  expect(screen.getByText('0 of 3 events')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByText('3 of 3 events')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Filter by year' })).toHaveValue('all');
});

it('hydrates the filters from the URL on load', () => {
  window.history.replaceState(null, '', '/timeline?jurisdiction=nsw&type=policy_amended');
  renderTimeline();
  expect(screen.getByRole('combobox', { name: 'Filter by jurisdiction' })).toHaveValue('nsw');
  expect(screen.getByRole('combobox', { name: 'Filter by event type' })).toHaveValue('policy_amended');
  expect(screen.getByText('1 of 3 events')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
});

it('falls back to unfiltered when URL values are malformed or unknown', () => {
  window.history.replaceState(null, '', '/timeline?year=abc&jurisdiction=zzz&type=bogus');
  renderTimeline();
  expect(screen.getByRole('combobox', { name: 'Filter by year' })).toHaveValue('all');
  expect(screen.getByRole('combobox', { name: 'Filter by jurisdiction' })).toHaveValue('all');
  expect(screen.getByRole('combobox', { name: 'Filter by event type' })).toHaveValue('all');
  expect(screen.getByText('3 of 3 events')).toBeInTheDocument();
});

it('ignores a well-formed year that no event carries', () => {
  window.history.replaceState(null, '', '/timeline?year=1990');
  renderTimeline();
  expect(screen.getByRole('combobox', { name: 'Filter by year' })).toHaveValue('all');
  expect(screen.getByText('3 of 3 events')).toBeInTheDocument();
});

it('writes chosen filters to the URL and removes them on clear', () => {
  renderTimeline();
  fireEvent.change(screen.getByRole('combobox', { name: 'Filter by jurisdiction' }), { target: { value: 'nsw' } });
  expect(new URLSearchParams(window.location.search).get('jurisdiction')).toBe('nsw');

  fireEvent.change(screen.getByRole('combobox', { name: 'Filter by year' }), { target: { value: '2025' } });
  const params = new URLSearchParams(window.location.search);
  expect(params.get('jurisdiction')).toBe('nsw');
  expect(params.get('year')).toBe('2025');
  expect(screen.getByText('1 of 3 events')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(window.location.search).toBe('');
  expect(screen.getByRole('combobox', { name: 'Filter by jurisdiction' })).toHaveValue('all');
  expect(screen.getByRole('combobox', { name: 'Filter by year' })).toHaveValue('all');
  expect(screen.getByText('3 of 3 events')).toBeInTheDocument();
});

it('re-syncs the filters when the browser navigates back or forward', () => {
  window.history.replaceState(null, '', '/timeline?jurisdiction=nsw');
  renderTimeline();
  expect(screen.getByRole('combobox', { name: 'Filter by jurisdiction' })).toHaveValue('nsw');

  act(() => {
    window.history.pushState(null, '', '/timeline?jurisdiction=federal');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(screen.getByRole('combobox', { name: 'Filter by jurisdiction' })).toHaveValue('federal');
  expect(screen.getByText('1 of 3 events')).toBeInTheDocument();
});

it('offers recovery chips ranked by the events each single-filter removal brings back', () => {
  window.history.replaceState(null, '', '/timeline?jurisdiction=nsw&type=policy_introduced');
  renderTimeline();
  expect(screen.getByText('0 of 3 events')).toBeInTheDocument();
  const group = screen.getByRole('group', { name: 'Recover events by removing a filter' });
  expect(within(group).getAllByRole('button').map((button) => button.textContent)).toEqual([
    'Show all event types (2 events)',
    'Show all jurisdictions (1 event)',
  ]);
});

it('a recovery chip removes only its own filter and shows the recovered events', () => {
  window.history.replaceState(null, '', '/timeline?jurisdiction=nsw&type=policy_introduced');
  renderTimeline();

  fireEvent.click(screen.getByRole('button', { name: 'Show all jurisdictions (1 event)' }));
  const params = new URLSearchParams(window.location.search);
  expect(params.get('jurisdiction')).toBeNull();
  expect(params.get('type')).toBe('policy_introduced');
  expect(document.activeElement).toBe(document.getElementById('filter-results'));
  expect(screen.getByRole('combobox', { name: 'Filter by jurisdiction' })).toHaveValue('all');
  expect(screen.getByText('1 of 3 events')).toBeInTheDocument();
  expect(screen.getByText('Federal guidance published')).toBeInTheDocument();
  expect(
    screen.queryByRole('group', { name: 'Recover events by removing a filter' }),
  ).not.toBeInTheDocument();
});

it('the type recovery chip keeps the jurisdiction filter untouched', () => {
  window.history.replaceState(null, '', '/timeline?jurisdiction=nsw&type=policy_introduced');
  renderTimeline();

  fireEvent.click(screen.getByRole('button', { name: 'Show all event types (2 events)' }));
  const params = new URLSearchParams(window.location.search);
  expect(params.get('type')).toBeNull();
  expect(params.get('jurisdiction')).toBe('nsw');
  expect(screen.getByRole('combobox', { name: 'Filter by event type' })).toHaveValue('all');
  expect(screen.getByText('2 of 3 events')).toBeInTheDocument();
  expect(screen.getByText('NSW framework amended')).toBeInTheDocument();
  expect(screen.getByText('NSW framework announced')).toBeInTheDocument();
});

it('offers no recovery chips when removing any single filter recovers nothing', () => {
  window.history.replaceState(null, '', '/timeline?jurisdiction=vic&type=policy_repealed');
  renderTimeline();
  expect(screen.getByText('0 of 3 events')).toBeInTheDocument();
  expect(screen.getByText('No matching events')).toBeInTheDocument();
  expect(
    screen.queryByRole('group', { name: 'Recover events by removing a filter' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
});

it('offers no recovery chips while a single filter is active', () => {
  window.history.replaceState(null, '', '/timeline?type=policy_repealed');
  renderTimeline();
  expect(screen.getByText('0 of 3 events')).toBeInTheDocument();
  expect(
    screen.queryByRole('group', { name: 'Recover events by removing a filter' }),
  ).not.toBeInTheDocument();
});
