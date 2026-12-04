import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DOT_TONES, ListRow, RowDot, reviewLabel, type ListRowProps } from './list-row';

const base: ListRowProps = {
  marker: <RowDot label="Confirmed" className={DOT_TONES.settled} />,
  title: 'Digital Duty of Care becomes law',
  action: { kind: 'link', href: '/analysis/duty-of-care' },
  review: null,
  summary: 'The Act received Royal Assent on 2 December 2026.',
  kind: 'Analysis',
  place: 'Federal',
  date: { label: '4 Dec 2026', dateTime: '2026-12-04' },
};

describe('reviewLabel', () => {
  it.each([
    ['verified', null],
    ['stale', 'Review due'],
    ['needs_review', 'Needs review'],
    ['pending', 'Needs review'],
  ])('labels %s as %s', (status, label) => {
    expect(reviewLabel(status)).toBe(label);
  });
});

describe('ListRow', () => {
  it('reads title, summary, kind, place and date in that order, with no label on a verified item', () => {
    render(<ListRow {...base} />);
    const row = screen.getByRole('article');
    expect(row).toHaveTextContent(
      'Digital Duty of Care becomes lawThe Act received Royal Assent on 2 December 2026.AnalysisFederal4 Dec 2026',
    );
    expect(within(row).getByRole('link', { name: base.title })).toHaveAttribute('href', '/analysis/duty-of-care');
    expect(within(row).getByRole('img', { name: 'Confirmed' })).toBeInTheDocument();
    expect(within(row).getByText('4 Dec 2026')).toHaveAttribute('datetime', '2026-12-04');
    expect(row).not.toHaveTextContent(/Review due|Needs review|Awaiting review|Verified/);
    expect(row).not.toHaveTextContent('·');
  });

  it('only gives rows with an anchor id a programmatic tabindex', () => {
    const { rerender } = render(<ListRow {...base} />);
    expect(screen.getByRole('article')).not.toHaveAttribute('tabindex');
    rerender(<ListRow {...base} id="dev-anchor-1" />);
    expect(screen.getByRole('article')).toHaveAttribute('tabindex', '-1');
  });

  it.each(['Review due', 'Needs review', 'Awaiting review'] as const)('always shows the %s label beside the title', (label) => {
    render(<ListRow {...base} review={label} />);
    const title = screen.getByRole('link', { name: base.title });
    const shown = screen.getByText(label);
    expect(title.compareDocumentPosition(shown) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(shown).toHaveClass('text-[var(--caution)]');
  });

  it('keeps one line from 1280px and two lines below', () => {
    const { container } = render(<ListRow {...base} />);
    const grid = container.querySelector('article > div')!;
    expect(grid.className).toContain('xl:grid-cols-[0.625rem_minmax(0,5fr)_minmax(0,4fr)_8.75rem_7.5rem_5.75rem]');
    expect(grid.className).toContain('grid-cols-[0.625rem_minmax(0,auto)_minmax(0,1fr)_auto]');
    expect(screen.getByRole('link', { name: base.title })).toHaveClass('xl:truncate');
  });

  it('opens an external source in a new tab', () => {
    render(<ListRow {...base} action={{ kind: 'external', href: 'https://www.example.gov.au/a' }} />);
    expect(screen.getByRole('link', { name: base.title })).toHaveAttribute('target', '_blank');
  });

  it('runs a button action, and a disclosure reports its state and panel', () => {
    const onClick = vi.fn();
    const { unmount } = render(<ListRow {...base} action={{ kind: 'button', onClick }} />);
    fireEvent.click(screen.getByRole('button', { name: base.title }));
    expect(onClick).toHaveBeenCalledTimes(1);
    unmount();

    const onToggle = vi.fn();
    render(
      <ListRow {...base} action={{ kind: 'disclosure', id: 'toggle', controls: 'panel', expanded: true, onToggle }}>
        <div id="panel">Details</div>
      </ListRow>,
    );
    const toggle = screen.getByRole('button', { name: base.title });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'panel');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('article')).toHaveTextContent('Details');
  });

  it('keeps secondary links above the row link so they stay clickable', () => {
    render(<ListRow {...base} links={<a href="https://www.example.gov.au/source">Source</a>} />);
    expect(screen.getByRole('link', { name: 'Source' }).parentElement).toHaveClass('relative', 'z-[1]');
  });
});
