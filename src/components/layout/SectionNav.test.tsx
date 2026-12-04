import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SectionNav } from './SectionNav';

const pathname = vi.hoisted(() => ({ current: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname.current }));

function renderAt(path: string) {
  pathname.current = path;
  return render(<SectionNav />);
}

describe('SectionNav', () => {
  it.each([
    ['/', 'Register views', ['Records', 'Timeline', 'Coverage map', 'Rule finder', 'Clause search', 'Following'], 'Records'],
    ['/timeline', 'Register views', ['Records', 'Timeline', 'Coverage map', 'Rule finder', 'Clause search', 'Following'], 'Timeline'],
    ['/coverage', 'Register views', ['Records', 'Timeline', 'Coverage map', 'Rule finder', 'Clause search', 'Following'], 'Coverage map'],
    ['/rule-finder', 'Register views', ['Records', 'Timeline', 'Coverage map', 'Rule finder', 'Clause search', 'Following'], 'Rule finder'],
    ['/search', 'Register views', ['Records', 'Timeline', 'Coverage map', 'Rule finder', 'Clause search', 'Following'], 'Clause search'],
    ['/following', 'Register views', ['Records', 'Timeline', 'Coverage map', 'Rule finder', 'Clause search', 'Following'], 'Following'],
    ['/this-week', 'Updates views', ['This week', 'Developments'], 'This week'],
    ['/developments', 'Updates views', ['This week', 'Developments'], 'Developments'],
    ['/guides', 'Collections views', ['Guides', 'Legislation', 'Courts', 'Analysis'], 'Guides'],
    ['/legislation', 'Collections views', ['Guides', 'Legislation', 'Courts', 'Analysis'], 'Legislation'],
    ['/courts', 'Collections views', ['Guides', 'Legislation', 'Courts', 'Analysis'], 'Courts'],
    ['/analysis', 'Collections views', ['Guides', 'Legislation', 'Courts', 'Analysis'], 'Analysis'],
    ['/methodology', 'About views', ['Methodology', 'Source status', 'Refusing sites', 'Reuse terms'], 'Methodology'],
    ['/status', 'About views', ['Methodology', 'Source status', 'Refusing sites', 'Reuse terms'], 'Source status'],
    ['/status/refusals', 'About views', ['Methodology', 'Source status', 'Refusing sites', 'Reuse terms'], 'Refusing sites'],
    ['/status/reuse', 'About views', ['Methodology', 'Source status', 'Refusing sites', 'Reuse terms'], 'Reuse terms'],
  ])('on %s lists the %s and marks the current one', (path, label, views, current) => {
    renderAt(path);
    const nav = screen.getByRole('navigation', { name: label });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(views);
    expect(links.filter((link) => link.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual([
      current,
    ]);
  });

  it('keeps tabs on one scrollable row instead of wrapping to a second row, and keeps 44px targets', () => {
    const { container } = renderAt('/status/reuse');
    expect(container.querySelector('.flex-nowrap')).not.toBeNull();
    expect(container.querySelector('.overflow-x-auto')).not.toBeNull();
    expect(container.querySelector('.no-scrollbar')).not.toBeNull();
    expect(container.querySelector('.flex-wrap')).toBeNull();
    for (const link of screen.getAllByRole('link')) expect(link).toHaveClass('min-h-11');
  });

  it.each([
    ['/policies/some-record', 'Register views', 'Records'],
    ['/guides/court-ai-rules', 'Collections views', 'Guides'],
    ['/analysis/some-piece', 'Collections views', 'Analysis'],
  ])('keeps section navigation on child route %s and marks %s as active section', (path, label, current) => {
    renderAt(path);
    const nav = screen.getByRole('navigation', { name: label });
    const links = within(nav).getAllByRole('link');
    expect(links.filter((link) => link.getAttribute('aria-current') === 'true').map((l) => l.textContent)).toEqual([
      current,
    ]);
  });

  it('renders nothing on /approve', () => {
    const { container } = renderAt('/approve');
    expect(container).toBeEmptyDOMElement();
  });
});
