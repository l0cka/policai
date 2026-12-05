import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { FilterBar, FilterSearch, FilterSelect } from '@/components/filter-bar';

function renderBar({ active = false, onClear = () => {}, value = '' } = {}) {
  const onSearch = vi.fn();
  const onSelect = vi.fn();
  render(
    <FilterBar label="Find things" shown={3} total={12} noun="things" active={active} onClear={onClear}>
      <FilterSearch label="Search things" placeholder="Search" value={value} onChange={onSearch} />
      <FilterSelect label="Filter by colour" value="all" onChange={onSelect}>
        <option value="all">All colours</option>
        <option value="red">Red</option>
      </FilterSelect>
    </FilterBar>,
  );
  return { onSearch, onSelect };
}

it('names the region, the search box and each select', () => {
  renderBar();
  const region = screen.getByRole('region', { name: 'Find things' });
  expect(within(region).getByRole('searchbox', { name: 'Search things' })).toBeInTheDocument();
  expect(within(region).getByRole('combobox', { name: 'Filter by colour' })).toHaveValue('all');
});

it('reports the typed search text and the chosen option', () => {
  const { onSearch, onSelect } = renderBar();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ink' } });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'red' } });
  expect(onSearch).toHaveBeenCalledWith('ink');
  expect(onSelect).toHaveBeenCalledWith('red');
});

it('announces the count as "N of M things" in a polite live region', () => {
  renderBar();
  expect(screen.getByText('3 of 12 things')).toHaveAttribute('aria-live', 'polite');
});

it('offers Clear filters only while a filter is active', () => {
  renderBar();
  expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
});

it('offers Copy link to this view only while a filter is active', () => {
  renderBar();
  expect(screen.queryByRole('button', { name: 'Copy link to this view' })).not.toBeInTheDocument();
});

it('offers Copy link to this view beside the count while a filter is active', () => {
  renderBar({ active: true });
  expect(screen.getByRole('button', { name: 'Copy link to this view' })).toBeInTheDocument();
});

it('clears every filter from one control', () => {
  const onClear = vi.fn();
  renderBar({ active: true, onClear });
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(onClear).toHaveBeenCalledTimes(1);
});

it('focuses the search box when / is pressed outside a field', () => {
  renderBar();
  fireEvent.keyDown(document.body, { key: '/' });
  expect(screen.getByRole('searchbox')).toHaveFocus();
});

it('shows a / key hint beside the search box', () => {
  renderBar();
  const region = screen.getByRole('region', { name: 'Find things' });
  expect(within(region).getByText('/')).toBeInTheDocument();
});

it('lets / type normally inside the search box', () => {
  renderBar();
  const searchbox = screen.getByRole('searchbox');
  expect(fireEvent.keyDown(searchbox, { key: '/' })).toBe(true);
  expect(searchbox).not.toHaveFocus();
});

it('hides the Clear search button while the search box is empty', () => {
  renderBar();
  expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
});

it('shows a named Clear search button once the search box has text', () => {
  renderBar({ value: 'ink' });
  expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument();
});

it('replaces the / hint with the clear button while typing', () => {
  renderBar({ value: 'ink' });
  const region = screen.getByRole('region', { name: 'Find things' });
  expect(within(region).queryByText('/')).not.toBeInTheDocument();
});

it('clears the search and returns focus to the input from the clear button', () => {
  const { onSearch } = renderBar({ value: 'ink' });
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(onSearch).toHaveBeenCalledWith('');
  expect(screen.getByRole('searchbox')).toHaveFocus();
});

it('clears the search on Escape while the input has text', () => {
  const { onSearch } = renderBar({ value: 'ink' });
  const searchbox = screen.getByRole('searchbox');
  searchbox.focus();
  expect(fireEvent.keyDown(searchbox, { key: 'Escape' })).toBe(false);
  expect(onSearch).toHaveBeenCalledWith('');
});

it('leaves Escape alone when the search box is already empty', () => {
  const { onSearch } = renderBar();
  const searchbox = screen.getByRole('searchbox');
  searchbox.focus();
  expect(fireEvent.keyDown(searchbox, { key: 'Escape' })).toBe(true);
  expect(onSearch).not.toHaveBeenCalled();
});
