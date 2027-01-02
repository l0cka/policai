import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => window.history.replaceState({}, '', '/'));
afterEach(() => vi.unstubAllGlobals());
import { PolicyBrowser } from './policy-browser';
import { UpcomingDeadlinesRail } from './upcoming-deadlines-rail';
import { REGISTER_PAGE_SIZE } from '@/lib/policy-register';
import type { Policy } from '@/types';

const policies: Policy[] = ['federal', 'nsw'].map((jurisdiction, index) => ({
  id: `record-${index}`,
  title: index ? 'NSW guidance' : 'Federal framework',
  description: index
    ? 'Court guidance for practitioners'
    : 'Public sector assurance',
  jurisdiction: jurisdiction as Policy['jurisdiction'],
  type: index ? 'guideline' : 'framework',
  status: index ? 'proposed' : 'active',
  effectiveDate: '2026-01-01',
  dates: [
    { type: 'issued', date: '2026-01-01', precision: 'year', primary: true },
  ],
  agencies: ['Test department'],
  tags: ['assurance'],
  themes: ['risk-assurance'],
  sourceUrl: 'https://example.gov.au/policy',
  content: '',
  aiSummary: '',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  verification: {
    status: 'verified',
    source: { url: 'https://example.gov.au/policy' },
    checkedAt: '2026-01-01',
  },
}));
const props = {
  policies,
};

const paginatedPolicies = Array.from({ length: REGISTER_PAGE_SIZE * 3 }, (_, index) => ({
  ...policies[index % 2],
  id: `page-record-${index}`,
  title: `Policy ${String(index).padStart(3, '0')}`,
}));

describe('Editorial register', () => {
  it('restores a shared view and keeps search, sort and pagination in the address', () => {
    window.history.replaceState({ marker: 'preserve' }, '', '/?q=Policy&jurisdiction=federal&view=table&page=2&sort=title:asc');
    render(<PolicyBrowser {...props} policies={paginatedPolicies} />);
    expect(screen.getByRole('searchbox')).toHaveValue('Policy');
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'all' } });
    expect(new URLSearchParams(window.location.search).get('q')).toBe('all');
    expect(new URLSearchParams(window.location.search).has('page')).toBe(false);
    expect(window.history.state.marker).toBe('preserve');
  });

  it('filters from the phone sheet as options are tapped and shows the count', () => {
    HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
    HTMLDialogElement.prototype.close = function close() { this.open = false; };
    const mixed = [props.policies[0], { ...props.policies[0], id: 'phone-nsw', jurisdiction: 'nsw' as const }];
    const other = mixed.filter((policy) => policy.jurisdiction !== 'nsw').length;
    render(<PolicyBrowser {...props} policies={mixed} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const sheet = screen.getByRole('dialog', { name: 'Filters' });
    expect(within(sheet).getByRole('button', { name: 'Show 2 policies' })).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: /^New South Wales/ }));
    expect(within(sheet).getByRole('button', { name: /^New South Wales/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(sheet).getByRole('button', { name: `Show ${2 - other} policy` }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.search).toContain('jurisdiction=nsw');
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
  });

  it('hides Copy link to this view until the register view carries state', () => {
    render(<PolicyBrowser {...props} />);
    expect(screen.queryByRole('button', { name: 'Copy link to this view' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'assurance' } });
    expect(screen.getByRole('button', { name: 'Copy link to this view' })).toBeInTheDocument();
  });

  it('copies the register URL with its filters', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    window.history.replaceState({}, '', '/?jurisdiction=federal');
    render(<PolicyBrowser {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy link to this view' }));
    expect(writeText.mock.calls[0][0]).toContain('jurisdiction=federal');
  });

  describe('register search scroll', () => {
    function stubMatchMedia(matches: boolean) {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: () => ({ matches }),
      });
    }

    function stubScrollIntoView() {
      const scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
      return scrollIntoView;
    }

    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('scrolls the register into view smoothly when the search form is submitted', () => {
      stubMatchMedia(false);
      const scrollIntoView = stubScrollIntoView();
      render(<PolicyBrowser {...props} />);
      fireEvent.submit(screen.getByRole('search'));
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' });
      expect(scrollIntoView.mock.instances[0]).toBe(document.getElementById('policy-register'));
    });

    it('scrolls the register into view instantly when reduced motion is requested', () => {
      stubMatchMedia(true);
      const scrollIntoView = stubScrollIntoView();
      render(<PolicyBrowser {...props} />);
      fireEvent.submit(screen.getByRole('search'));
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto' });
    });
  });

  it.each([
    ['jurisdiction', 'Jurisdiction'],
    ['type', 'Type'],
    ['status', 'Status'],
    ['title', 'Policy'],
    ['effectiveDate', 'Key date'],
  ])('synchronizes %s in both directions between the dropdown and header', (field, label) => {
    render(<PolicyBrowser {...props} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Table' })[0]);
    const select = screen.getByRole('combobox', { name: 'Sort policies' });
    const header = within(screen.getByRole('table')).getByRole('button', { name: label });
    for (const direction of ['asc', 'desc']) {
      expect(within(select).getAllByRole('option').some((option) =>
        (option as HTMLOptionElement).value === `${field}:${direction}`,
      )).toBe(true);
      fireEvent.change(select, { target: { value: `${field}:${direction}` } });
      expect(header.closest('th')).toHaveAttribute('aria-sort', direction === 'asc' ? 'ascending' : 'descending');
      fireEvent.click(header);
      expect(select).toHaveValue(`${field}:${direction === 'asc' ? 'desc' : 'asc'}`);
    }
  });

  it.each(['search', 'jurisdiction', 'type', 'status'])('resets pagination when %s changes', (filter) => {
    render(<PolicyBrowser {...props} policies={paginatedPolicies} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    if (filter === 'search') {
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Policy' } });
    } else {
      const name = { jurisdiction: /Federal/, type: /Framework/, status: /^Active/ }[filter]!;
      fireEvent.click(within(screen.getByRole('group', { name: 'Register filters' })).getByRole('checkbox', { name }));
    }
    expect(screen.getByText(/Page 1 of/)).toBeInTheDocument();
  });

  it('retains the focused header through repeated sorts and resets pagination from either control', () => {
    render(<PolicyBrowser {...props} policies={paginatedPolicies} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Table' })[0]);
    const header = within(screen.getByRole('table')).getByRole('button', { name: 'Policy' });
    for (const direction of ['ascending', 'descending', 'ascending', 'descending']) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
      header.focus();
      fireEvent.click(header);
      expect(header).toHaveFocus();
      expect(header.closest('th')).toHaveAttribute('aria-sort', direction);
      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort policies' }), {
      target: { value: 'effectiveDate:asc' },
    });
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
  }, 20000);

  it('shows 25 records on a page and the rest on the following pages', () => {
    render(<PolicyBrowser {...props} policies={paginatedPolicies.slice(0, 30)} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Table' })[0]);
    const recordLinks = () => within(screen.getByRole('table')).getAllByRole('link', { name: /^View / });
    expect(recordLinks()).toHaveLength(25);
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(recordLinks()).toHaveLength(5);
  });

  it('corrects an out-of-range page in the address to the last page', () => {
    window.history.replaceState({}, '', '/?page=999');
    render(<PolicyBrowser {...props} policies={paginatedPolicies} />);
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get('page')).toBe('3');
  });

  it('corrects a deep-linked page that an active filter narrows below', () => {
    window.history.replaceState({}, '', '/?jurisdiction=federal&page=9');
    render(<PolicyBrowser {...props} policies={paginatedPolicies} />);
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
    const params = new URLSearchParams(window.location.search);
    expect(params.get('page')).toBe('2');
    expect(params.get('jurisdiction')).toBe('federal');
  });

  it('drops the page parameter when no records match', () => {
    window.history.replaceState({}, '', '/?q=affidavit&page=4');
    render(<PolicyBrowser {...props} policies={paginatedPolicies} />);
    expect(screen.getByRole('status')).toHaveTextContent('0 policies');
    expect(new URLSearchParams(window.location.search).has('page')).toBe(false);
  });

  it('filters the register from the jurisdiction disclosure in the bar', () => {
    render(<PolicyBrowser {...props} />);
    const filters = screen.getByRole('group', { name: 'Register filters' });
    const federal = within(filters).getByRole('checkbox', { name: /Federal/ });
    expect(federal).not.toBeChecked();
    fireEvent.click(federal);
    expect(federal).toBeChecked();
    expect(new URLSearchParams(window.location.search).get('jurisdiction')).toBe('federal');
    expect(screen.getByRole('status')).toHaveTextContent('1 policy in the register');
  });

  it('nests each record title under the register heading', () => {
    render(<PolicyBrowser {...props} policies={paginatedPolicies} />);
    const register = screen.getByRole('region', { name: 'Policy register' });
    expect(within(register).getByRole('heading', { level: 2, name: 'Policy register' })).toBeInTheDocument();
    expect(within(register).getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(0);
    expect(within(register).queryAllByRole('heading', { level: 2 })).toHaveLength(1);
  });

  it('leads with search and readable records', () => {
    render(<PolicyBrowser {...props} />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Australian AI policy.' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveAccessibleName(
      'Search policies, agencies or topics',
    );
    expect(screen.getAllByRole('group', { name: 'Policy view' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'List' })[0]).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('preserves multi-select and combined filters, chips, search reset and shortcut', () => {
    render(<PolicyBrowser {...props} />);
    const filters = screen.getByRole('group', { name: 'Register filters' });
    fireEvent.click(within(filters).getByRole('checkbox', { name: /Federal/ }));
    fireEvent.click(
      within(filters).getByRole('checkbox', { name: /New South Wales/ }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('2 policies');
    fireEvent.click(
      within(filters).getByRole('checkbox', { name: /Proposed/ }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('1 policy');
    expect(
      screen.queryByRole('link', { name: 'Federal framework' }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove filter: Proposed' }),
    );
    expect(document.activeElement).toBe(document.getElementById('register-results'));
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'public sector' },
    });
    expect(screen.getByRole('status')).toHaveTextContent('1 policy');
    fireEvent.click(
      screen.getByRole('button', { name: 'Clear search and filters' }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('2 policies');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('moves focus to the results count when a theme chip is removed', () => {
    window.history.replaceState({}, '', '/?theme=risk-assurance');
    render(<PolicyBrowser {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent('2 policies');
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove filter: Risk and assurance' }),
    );
    expect(document.activeElement).toBe(document.getElementById('register-results'));
    expect(new URLSearchParams(window.location.search).get('theme')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('2 policies');
  });

  it('closes filter disclosures with Escape and returns focus to the disclosure', () => {
    const { container } = render(<PolicyBrowser {...props} />);
    const details = container.querySelector('details')!;
    details.open = true;
    const checkbox = within(details).getByRole('checkbox', { name: /Federal/ });
    checkbox.focus();
    fireEvent.keyDown(checkbox, { key: 'Escape' });
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')).toHaveFocus();
  });

  it('closes an open filter disclosure when the click lands outside it', () => {
    const { container } = render(<PolicyBrowser {...props} />);
    const details = container.querySelector('details')!;
    details.open = true;
    fireEvent.click(screen.getByRole('searchbox'));
    expect(details.open).toBe(false);
  });

  it('keeps an open filter disclosure open when the click lands inside it', () => {
    const { container } = render(<PolicyBrowser {...props} />);
    const details = container.querySelector('details')!;
    details.open = true;
    fireEvent.click(within(details).getByRole('checkbox', { name: /Federal/ }));
    expect(details.open).toBe(true);
  });

  it('keeps year-only dates and full-record navigation in editorial rows', () => {
    render(<PolicyBrowser {...props} />);
    expect(
      screen.getAllByRole('link', { name: 'Federal framework' })[0],
    ).toHaveAttribute('href', '/policies/record-0');
    expect(
      screen.getAllByRole('link', {
        name: 'Official source for Federal framework',
      })[0],
    ).toHaveAttribute('href', 'https://example.gov.au/policy');
    expect(screen.getAllByText('2026').length).toBeGreaterThan(0);
    expect(screen.queryByText('01 Jan 2026')).not.toBeInTheDocument();
  });

  it('previews a record beside the list and returns to the overview when closed', () => {
    render(<PolicyBrowser {...props} />);
    expect(screen.queryByRole('region', { name: 'Record preview' })).not.toBeInTheDocument();
    const opener = screen.getAllByRole('button', { name: 'Preview Federal framework' })[0];
    fireEvent.click(opener);
    const preview = screen.getByRole('region', { name: 'Record preview' });
    expect(preview).toHaveFocus();
    expect(within(preview).getByRole('heading', { level: 2, name: 'Federal framework' })).toBeInTheDocument();
    expect(within(preview).getByRole('link', { name: 'Open record' })).toHaveAttribute('href', '/policies/record-0');
    expect(within(preview).getByRole('link', { name: 'Official source' })).toHaveAttribute(
      'href',
      'https://example.gov.au/policy',
    );
    fireEvent.click(within(preview).getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByRole('region', { name: 'Record preview' })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('closes the preview with Escape from the pane or a nested control and restores focus to the opener', () => {
    render(<PolicyBrowser {...props} />);
    const opener = screen.getAllByRole('button', { name: 'Preview Federal framework' })[0];
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByRole('region', { name: 'Record preview' }), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Record preview' })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    fireEvent.click(opener);
    fireEvent.keyDown(
      within(screen.getByRole('region', { name: 'Record preview' })).getByRole('link', { name: 'Open record' }),
      { key: 'Escape' },
    );
    expect(screen.queryByRole('region', { name: 'Record preview' })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('leaves other controls alone when Escape is pressed with the preview closed', () => {
    render(<PolicyBrowser {...props} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'framework' } });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.getByRole('searchbox')).toHaveValue('framework');
    expect(screen.queryByRole('region', { name: 'Record preview' })).not.toBeInTheDocument();
  });

  it('lists upcoming recorded dates with an honest countdown', () => {
    const upcoming = (policyId: string, policyTitle: string, dateType: 'effective' | 'consultation_closed' | 'commenced', date: string, precision: 'day' | 'month') => ({
      policyId, policyTitle, dateType, date, precision,
      label: { effective: 'Takes effect', consultation_closed: 'Consultation closes', commenced: 'Commences' }[dateType],
      jurisdiction: 'federal' as const, type: 'guideline' as const, status: 'active' as const,
      reviewDue: false, sourceUrl: 'https://example.gov.au/policy',
    });
    render(
      <PolicyBrowser
        {...props}
        today="2026-09-23"
        upcomingDates={[
          upcoming('record-1', 'NSW guidance', 'consultation_closed', '2026-09-23', 'day'),
          upcoming('record-0', 'Federal framework', 'effective', '2026-10-20', 'day'),
          upcoming('record-2', 'Month rule', 'commenced', '2026-12-01', 'month'),
        ]}
      />,
    );
    const section = screen.getByRole('heading', { name: 'Coming up' }).closest('section') as HTMLElement;
    expect(within(section).getByRole('link', { name: 'Federal framework' })).toHaveAttribute('href', '/policies/record-0');
    expect(section).toHaveTextContent('Takes effect · 20 October 2026 · in 27 days');
    expect(section).toHaveTextContent('Consultation closes · 23 September 2026 · today');
    expect(section).toHaveTextContent('Commences · December 2026');
    expect(section).not.toHaveTextContent(/December 2026 ·/);
    expect(within(section).getByRole('link', { name: /All upcoming dates/ })).toHaveAttribute('href', '/this-week');
  });

  it('omits the upcoming panel when nothing is scheduled', () => {
    render(<PolicyBrowser {...props} today="2026-09-23" upcomingDates={[]} />);
    expect(screen.queryByRole('heading', { name: 'Coming up' })).not.toBeInTheDocument();
  });

  it('puts one deadline line above the list on phones when a deadline falls within 14 days', () => {
    const deadline = {
      policyId: 'record-1', policyTitle: 'NSW guidance', dateType: 'consultation_closed' as const,
      date: '2026-09-29', precision: 'day' as const, label: 'Consultation closes',
      jurisdiction: 'nsw' as const, type: 'guideline' as const, status: 'proposed' as const,
      reviewDue: false, sourceUrl: 'https://example.gov.au/policy',
    };
    const { container } = render(<PolicyBrowser {...props} today="2026-09-23" dueSoon={{ count: 2, first: deadline }} />);
    const strip = screen.getByRole('link', { name: /2 deadlines within 14 days/ });
    expect(strip).toHaveTextContent('2 deadlines within 14 days first 29 Sep 2026View');
    expect(strip).toHaveAttribute('href', '/this-week#coming-up');
    expect(strip).toHaveClass('lg:hidden');
    expect(container.querySelector('.editorial-register')?.firstElementChild).toBe(strip);
  });

  it('shows no deadline line when no deadline falls within 14 days', () => {
    render(<PolicyBrowser {...props} today="2026-09-23" dueSoon={null} />);
    expect(screen.queryByRole('link', { name: /within 14 days/ })).not.toBeInTheDocument();
  });

  it('places the server-rendered deadlines rail in the register overview', () => {
    render(
      <PolicyBrowser
        {...props}
        today="2026-09-23"
        deadlinesRail={<UpcomingDeadlinesRail items={[]} today="2026-09-23" />}
      />,
    );
    const overview = screen.getByRole('complementary', { name: 'Register overview' });
    expect(within(overview).getByRole('heading', { name: 'Upcoming deadlines' })).toBeInTheDocument();
    expect(overview).toHaveTextContent('No upcoming deadlines recorded');
  });

  it('shows quick-start orientation links, status key, and a zero-result clause search handoff', () => {
    render(<PolicyBrowser {...props} />);
    const quickStart = screen.getByRole('navigation', { name: 'Quick start' });
    expect(within(quickStart).getByRole('link', { name: 'Find your rules' })).toHaveAttribute('href', '/rule-finder');
    expect(within(quickStart).getByRole('link', { name: 'Sector guides' })).toHaveAttribute('href', '/guides');
    expect(within(quickStart).getByRole('link', { name: 'Search clauses' })).toHaveAttribute('href', '/search');
    expect(screen.getByLabelText('Status key')).toHaveTextContent('Proposed or upcoming');

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'affidavit verification' } });
    expect(screen.getByRole('link', { name: 'Search inside clause text' })).toHaveAttribute(
      'href',
      '/search?q=affidavit%20verification',
    );
  });

  it('recovers records from the zero-result state with one-click filter suggestions', () => {
    window.history.replaceState({}, '', '/?q=public+sector&jurisdiction=nsw');
    render(<PolicyBrowser {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent('0 policies');
    const suggestions = screen.getByRole('group', { name: 'Recover records by removing a filter' });
    expect(within(suggestions).getByRole('button', { name: 'Clear search (1 record)' })).toBeInTheDocument();
    expect(within(suggestions).getByRole('button', { name: 'Remove New South Wales (1 record)' })).toBeInTheDocument();
    fireEvent.click(within(suggestions).getByRole('button', { name: 'Remove New South Wales (1 record)' }));
    expect(document.activeElement).toBe(document.getElementById('register-results'));
    expect(screen.getByRole('status')).toHaveTextContent('1 policy');
    expect(screen.getByRole('link', { name: 'Federal framework' })).toBeInTheDocument();
    const params = new URLSearchParams(window.location.search);
    expect(params.get('q')).toBe('public sector');
    expect(params.has('jurisdiction')).toBe(false);
  });

  it('clears only the search when the suggestion targets it', () => {
    window.history.replaceState({}, '', '/?q=public+sector&jurisdiction=nsw');
    render(<PolicyBrowser {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear search (1 record)' }));
    expect(screen.getByRole('link', { name: 'NSW guidance' })).toBeInTheDocument();
    const params = new URLSearchParams(window.location.search);
    expect(params.has('q')).toBe(false);
    expect(params.get('jurisdiction')).toBe('nsw');
  });

  it('omits the suggestions when a single search alone returns nothing', () => {
    window.history.replaceState({}, '', '/?q=affidavit');
    render(<PolicyBrowser {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent('0 policies');
    expect(screen.queryByRole('group', { name: 'Recover records by removing a filter' })).not.toBeInTheDocument();
  });

  it('omits the suggestions when a single filter alone returns nothing', () => {
    window.history.replaceState({}, '', '/?jurisdiction=act');
    render(<PolicyBrowser {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent('0 policies');
    expect(screen.queryByRole('group', { name: 'Recover records by removing a filter' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset the register' })).toBeInTheDocument();
  });
});
