import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PolicaiLogo } from './PolicaiLogo';
import { Header } from './Header';
const pathname = vi.hoisted(() => ({ current: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname.current }));

function renderHeader(path = '/') {
  pathname.current = path;
  return render(
    <Header
      collectedAt="2026-09-21T02:00:00Z"
      collectionHealth="healthy"
      successfulSourceCount={10}
      dueSourceCount={10}
      renderedAt="2026-09-21T03:00:00Z"
      recordCount={104}
    />,
  );
}

describe('Editorial identity and navigation', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-21T05:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('links collection freshness to Source status, separately from record verification', () => {
    renderHeader();
    const sidebar = screen.getByRole('complementary', { name: 'Site' });
    const status = within(sidebar).getByRole('link', { name: /^Source status:/ });
    expect(status).toHaveAttribute('href', '/status');
    expect(status.getAttribute('aria-label')).toMatch(/collected 21 sept? 2026/);
    expect(screen.queryByText(/DATA CURRENT TO/)).not.toBeInTheDocument();
  });

  it('uses the companion vector mark and lowercase wordmark', () => {
    const { container } = render(<PolicaiLogo />);
    expect(container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 64 76');
    expect(screen.getByText('policai')).toBeInTheDocument();
  });

  it('names every page in the sidebar under plain group labels, with no dropdown', () => {
    renderHeader();
    const primary = screen.getByRole('navigation', { name: 'Primary' });
    const groups = within(primary).getAllByRole('group');
    expect(groups.map((group) => within(group).getAllByRole('link').map((link) => link.textContent))).toEqual([
      ['Records104', 'Timeline', 'Coverage map', 'Rule finder', 'Clause search', 'Following'],
      ['This week', 'Developments'],
      ['Guides', 'Legislation', 'Courts', 'Analysis'],
    ]);
    expect(groups.map((group) => group.getAttribute('aria-labelledby')).map((id) => document.getElementById(id!)?.textContent)).toEqual([
      'Register',
      'Updates',
      'Collections',
    ]);
    expect(within(primary).queryByRole('link', { name: 'Register' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Explore' })).not.toBeInTheDocument();
    const about = screen.getByRole('navigation', { name: 'About Policai' });
    expect(within(about).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/status', '/methodology']);
  });

  it('puts the site switcher under the wordmark, marking this site and linking the other two', () => {
    renderHeader();
    const sidebar = screen.getByRole('complementary', { name: 'Site' });
    const sites = within(sidebar).getByRole('navigation', { name: 'Policai sites' });
    const links = within(sites).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
      ['Register', 'https://policai.org', 'true'],
      ['A2J', 'https://a2j.policai.org', null],
      ['Audit', 'https://audit.policai.org', null],
    ]);
    expect(links.map((link) => link.getAttribute('title'))).toEqual([
      'Register: Public AI rules register',
      'A2J: Access to justice radar',
      'Audit: Private audit packs & workspaces',
    ]);
    expect(within(sidebar).getByText('Public AI rules register')).toBeInTheDocument();
    const wordmark = within(sidebar).getByRole('link', { name: 'Policai home' });
    expect(wordmark.nextElementSibling).toBe(sites);
    for (const link of links) expect(link).toHaveClass('h-[30px]', 'pointer-coarse:h-11', 'rounded-md', 'font-medium');
    expect(sites).toHaveClass('grid-flow-col', 'auto-cols-fr', 'rounded-lg', 'p-0.5', 'bg-border');
    expect(within(sidebar).getAllByRole('link', { name: /A2J|Policai register/ })).toEqual([links[1]]);
  });

  it.each([
    ['/', 'Records', 'page'],
    ['/policies/some-record', 'Records', 'true'],
    ['/timeline', 'Timeline', 'page'],
    ['/coverage', 'Coverage map', 'page'],
    ['/search', 'Clause search', 'page'],
    ['/following', 'Following', 'page'],
    ['/this-week', 'This week', 'page'],
    ['/developments', 'Developments', 'page'],
    ['/guides', 'Guides', 'page'],
    ['/guides/court-ai-rules', 'Guides', 'true'],
    ['/legislation', 'Legislation', 'page'],
    ['/courts', 'Courts', 'page'],
    ['/analysis/some-piece', 'Analysis', 'true'],
    ['/methodology', 'Methodology', 'page'],
    ['/status', 'Source status', 'page'],
    ['/status/refusals', 'Source status', 'true'],
    ['/status/reuse', 'Source status', 'true'],
  ])('marks %s as %s in the sidebar', (path, name, current) => {
    renderHeader(path);
    const sidebar = screen.getByRole('complementary', { name: 'Site' });
    const marked = within(sidebar)
      .getAllByRole('link')
      .filter((link) => link.hasAttribute('aria-current') && !link.closest('nav[aria-label="Policai sites"]'));
    expect(marked.map((link) => [link.textContent?.replace(/\d+$/, ''), link.getAttribute('aria-current')])).toEqual([[name, current]]);
  });

  it('shows the source status label in the sidebar only when it needs attention', () => {
    renderHeader();
    const sidebar = () => screen.getByRole('complementary', { name: 'Site' });
    expect(within(sidebar()).getByRole('link', { name: /^Source status:/ })).toHaveTextContent(/^Source status$/);
    cleanup();
    vi.setSystemTime(new Date('2026-09-25T05:00:00Z'));
    renderHeader();
    expect(within(sidebar()).getByRole('link', { name: /^Source status:/ })).toHaveTextContent(
      /^Source statusLast collected 21 Sept? 2026$/,
    );
  });

  it('opens the menu on the site switcher and the same named pages, and returns focus on Escape', () => {
    renderHeader();
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const menu = document.getElementById('mobile-navigation')!;
    const sites = within(menu).getByRole('navigation', { name: 'Policai sites' });
    expect(menu.firstElementChild).toBe(sites);
    const mobile = screen.getByRole('navigation', { name: 'Mobile' });
    for (const [name, href] of [
      ['Records', '/'],
      ['This week', '/this-week'],
      ['Developments', '/developments'],
      ['Legislation', '/legislation'],
      ['Courts', '/courts'],
      ['Analysis', '/analysis'],
      ['Methodology', '/methodology'],
    ]) {
      expect(within(mobile).getByRole('link', { name: new RegExp(`^${name}`) })).toHaveAttribute('href', href);
    }
    expect(within(mobile).getByRole('link', { name: /^Source status:/ })).toHaveAttribute('href', '/status');
    expect(within(mobile).queryByRole('link', { name: 'A2J' })).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: 'Mobile' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus();
  });

  it('lists the sidebar pages in the same order in the mobile menu and marks the current one', () => {
    renderHeader('/timeline');
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const mobile = screen.getByRole('navigation', { name: 'Mobile' });
    expect(within(mobile).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/timeline',
      '/coverage',
      '/rule-finder',
      '/search',
      '/following',
      '/this-week',
      '/developments',
      '/guides',
      '/legislation',
      '/courts',
      '/analysis',
      '/status',
      '/methodology',
    ]);
    expect(
      within(mobile)
        .getAllByRole('link')
        .filter((link) => link.getAttribute('aria-current') === 'page')
        .map((link) => link.textContent),
    ).toEqual(['Timeline']);
  });

  it('offers the colour theme in the header and in the open mobile menu, each under its own name', () => {
    renderHeader();
    expect(screen.getByRole('radiogroup', { name: 'Colour theme, header' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Colour theme, menu' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const menu = screen.getByRole('radiogroup', { name: 'Colour theme, menu' });
    fireEvent.click(within(menu).getByRole('radio', { name: 'Dark' }));
    expect(
      within(screen.getByRole('radiogroup', { name: 'Colour theme, header' })).getByRole('radio', { name: 'Dark' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('navigation', { name: 'Mobile' })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('radio', { name: 'System' }));
  });

  it.each([
    ['/', 'Register', 'page'],
    ['/policies/some-record', 'Register', 'true'],
    ['/developments', 'Updates', 'true'],
    ['/courts', 'Collections', 'true'],
    ['/status', null, null],
  ])('marks the section of %s in the phone bar', (path, name, current) => {
    renderHeader(path);
    const links = within(screen.getByRole('navigation', { name: 'Sections' })).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Register', 'Updates', 'Collections']);
    const marked = links.filter((link) => link.hasAttribute('aria-current'));
    expect(marked.map((link) => [link.textContent, link.getAttribute('aria-current')])).toEqual(name ? [[name, current]] : []);
  });

  it('points the menu button at the menu only while the menu exists', () => {
    renderHeader();
    const toggle = screen.getByRole('button', { name: 'Open menu' });
    expect(toggle).not.toHaveAttribute('aria-controls');
    fireEvent.click(toggle);
    const controlled = screen.getByRole('button', { name: 'Close menu' }).getAttribute('aria-controls');
    expect(document.getElementById(controlled ?? '')).toContainElement(
      screen.getByRole('navigation', { name: 'Mobile' }),
    );
  });

  it('gives the phone bar status link a 44px target and sidebar links one on touch screens', () => {
    renderHeader();
    const bar = screen.getByRole('banner');
    expect(within(bar).getByRole('link', { name: /^Source status:/ })).toHaveClass('min-h-11');
    const sidebar = screen.getByRole('complementary', { name: 'Site' });
    const sites = within(sidebar).getByRole('navigation', { name: 'Policai sites' });
    for (const link of within(sidebar).getAllByRole('link').filter((item) => item.textContent !== 'policai')) {
      expect(link).toHaveClass(sites.contains(link) ? 'pointer-coarse:h-11' : 'pointer-coarse:min-h-11');
    }
  });

  it('keeps the mobile menu open when focus returns to its toggle', () => {
    renderHeader();
    const toggle = screen.getByRole('button', { name: 'Open menu' });
    fireEvent.click(toggle);
    const mobile = screen.getByRole('navigation', { name: 'Mobile' });
    const register = within(mobile).getByRole('link', { name: /^Records/ });
    fireEvent.blur(register, { relatedTarget: toggle });
    expect(screen.getByRole('navigation', { name: 'Mobile' })).toBeInTheDocument();
    fireEvent.blur(register, { relatedTarget: document.body });
    expect(screen.queryByRole('navigation', { name: 'Mobile' })).not.toBeInTheDocument();
  });
});
