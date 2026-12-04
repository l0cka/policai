import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Footer } from './Footer';

it('lists every page under its group below 1024px, with the utilities the sidebar lacks', () => {
  render(<Footer collectedAt="2026-10-16T19:35:00.990Z" />);
  const footer = screen.getByRole('navigation', { name: 'Footer' });
  for (const [name, href] of [
    ['Records', '/'],
    ['Timeline', '/timeline'],
    ['Coverage map', '/coverage'],
    ['Rule finder', '/rule-finder'],
    ['Clause search', '/search'],
    ['Following', '/following'],
    ['This week', '/this-week'],
    ['Developments', '/developments'],
    ['RSS', '/feed.xml'],
    ['Legislation', '/legislation'],
    ['Courts', '/courts'],
    ['Analysis', '/analysis'],
    ['Methodology', '/methodology'],
    ['Source status', '/status'],
    ['Refusing sites', '/status/refusals'],
    ['Reuse terms', '/status/reuse'],
    ['API', '/api/policies'],
    ['Feedback', 'https://github.com/l0cka/policai/issues'],
  ]) {
    expect(within(footer).getByRole('link', { name })).toHaveAttribute('href', href);
  }
  expect(screen.getByRole('radiogroup', { name: 'Colour theme' })).toBeInTheDocument();
});

it('keeps only the links the sidebar lacks from 1024px', () => {
  render(<Footer collectedAt="2026-10-16T19:35:00.990Z" />);
  const footer = screen.getByRole('navigation', { name: 'Footer' });
  const shownOnDesktop = within(footer)
    .getAllByRole('link')
    .filter((link) => !link.className.includes('lg:hidden') && !link.parentElement?.className.includes('lg:hidden'))
    .map((link) => link.textContent);
  expect(shownOnDesktop).toEqual([
    'RSS',
    'Refusing sites',
    'Reuse terms',
    'API',
    'GitHub',
    'Feedback',
    'Terms',
    'Privacy policy',
    'Disclaimer',
  ]);
  expect(within(footer).getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
    'href',
    'https://audit.policai.org/privacy',
  );
  expect(within(footer).getByText('Register').parentElement).toHaveClass('lg:hidden');
  expect(within(footer).getByText('Collections').parentElement).toHaveClass('lg:hidden');
});

it('says when the data was last collected, in Sydney time', () => {
  render(<Footer collectedAt="2026-10-16T19:35:00.990Z" />);
  expect(screen.getByRole('contentinfo')).toHaveTextContent(/Collected 17 Oct 2026,? 06:35 /);
});

it('falls back when nothing has been collected', () => {
  render(<Footer collectedAt={null} />);
  expect(screen.getByRole('contentinfo')).toHaveTextContent('SOURCE STATUS IN METHODOLOGY');
});
