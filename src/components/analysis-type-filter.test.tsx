import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisTypeFilter, type AnalysisTypeCounts } from './analysis-type-filter';

let query = '';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(query) }));

const COUNTS: AnalysisTypeCounts = { weekly_briefing: 3, instrument_note: 1, explainer: 2 };

describe('AnalysisTypeFilter', () => {
  beforeEach(() => {
    query = '';
  });

  it('shows every article when no format is chosen', () => {
    const { container } = render(
      <AnalysisTypeFilter typeCounts={COUNTS} totalCount={6} />,
    );
    expect(screen.getByRole('link', { name: 'All' })).toHaveAttribute('aria-current', 'page');
    expect(container.querySelector('style')).toBeNull();
  });

  it('hides articles of other formats for ?type=', () => {
    query = 'type=explainer';
    const { container } = render(
      <AnalysisTypeFilter typeCounts={COUNTS} totalCount={6} />,
    );
    expect(screen.getByRole('link', { name: /Explainer/ })).toHaveAttribute('aria-current', 'page');
    expect(container.querySelector('style')?.textContent).toBe(
      '[data-article-type]:not([data-article-type="explainer"]){display:none}',
    );
    expect(screen.queryByText(/No published/)).toBeNull();
  });

  it('says so when a format has no published articles', () => {
    query = 'type=weekly_briefing';
    const { container } = render(
      <AnalysisTypeFilter typeCounts={{ explainer: 2 }} totalCount={2} />,
    );
    expect(screen.getByText(/No published .* yet/)).toBeInTheDocument();
    expect(container.querySelector('style')?.textContent).toBe(
      '[data-article-type]:not([data-article-type="weekly_briefing"]){display:none}',
    );
  });

  it('ignores an unknown format', () => {
    query = 'type=%22%5D%7Bx';
    const { container } = render(
      <AnalysisTypeFilter typeCounts={COUNTS} totalCount={6} />,
    );
    expect(container.querySelector('style')).toBeNull();
  });

  it('shows each format count on its pill and omits zero-count noise', () => {
    query = '';
    render(
      <AnalysisTypeFilter
        typeCounts={{ weekly_briefing: 3, explainer: 2 }}
        totalCount={5}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Filter by format' });
    expect(nav).toHaveTextContent('Weekly briefing3');
    expect(nav).toHaveTextContent('Explainer2');
    expect(screen.getByRole('link', { name: 'Instrument note' })).toBeInTheDocument();
  });

  it('announces the visible count and active format', () => {
    query = 'type=instrument_note';
    render(<AnalysisTypeFilter typeCounts={COUNTS} totalCount={6} />);
    expect(screen.getByText('Showing 1 of 6 pieces · instrument note')).toBeInTheDocument();
  });

  it('announces the all-formats count in the singular', () => {
    query = '';
    render(<AnalysisTypeFilter typeCounts={{ explainer: 1 }} totalCount={1} />);
    expect(screen.getByText('Showing 1 of 1 piece · all formats')).toBeInTheDocument();
  });

  it('reports zero visible pieces for a format with none', () => {
    query = 'type=instrument_note';
    render(<AnalysisTypeFilter typeCounts={{ explainer: 2 }} totalCount={2} />);
    expect(screen.getByText('Showing 0 of 2 pieces · instrument note')).toBeInTheDocument();
  });
});