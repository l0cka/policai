import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Footer } from './Footer';

it('lists every page under its section, with the utilities moved out of the header', () => {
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

it('says when the data was last collected, in Sydney time', () => {
  render(<Footer collectedAt="2026-10-16T19:35:00.990Z" />);
  expect(screen.getByRole('contentinfo')).toHaveTextContent(/Collected 17 Oct 2026,? 06:35 /);
});

it('falls back when nothing has been collected', () => {
  render(<Footer collectedAt={null} />);
  expect(screen.getByRole('contentinfo')).toHaveTextContent('SOURCE STATUS IN METHODOLOGY');
});
