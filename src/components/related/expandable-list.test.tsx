import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RELATED_VISIBLE_LIMIT } from '@/lib/related-policies';
import { ExpandableList } from './expandable-list';

function listNode(prefix: string, count: number) {
  return Array.from({ length: count }, (_, index) => <li key={index}>{prefix} {index}</li>);
}

describe('ExpandableList', () => {
  it('hides the expander at exactly the visible limit', () => {
    render(
      <ExpandableList
        label="Related instruments"
        total={RELATED_VISIBLE_LIMIT}
        visible={listNode('Item', RELATED_VISIBLE_LIMIT)}
        rest={listNode('Rest', 3)}
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(RELATED_VISIBLE_LIMIT);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the expander one item past the limit, counting the total from data', () => {
    render(
      <ExpandableList
        label="Related instruments"
        total={RELATED_VISIBLE_LIMIT + 1}
        visible={listNode('Item', RELATED_VISIBLE_LIMIT)}
        rest={listNode('Rest', 1)}
      />,
    );
    expect(screen.getByRole('button', { name: `Show all ${RELATED_VISIBLE_LIMIT + 1} related` })).toBeInTheDocument();
    expect(screen.queryByText('Rest 0')).toBeNull();
  });

  it('toggles aria-expanded and the label between expand and collapse on each click', () => {
    render(
      <ExpandableList
        label="Related instruments"
        total={12}
        visible={listNode('Item', RELATED_VISIBLE_LIMIT)}
        rest={listNode('Rest', 4)}
      />,
    );
    const button = screen.getByRole('button', { name: 'Show all 12 related' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveTextContent('Show fewer');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveTextContent('Show all 12 related');
  });

  it('renders the rest of the list only while expanded and removes it from the DOM on collapse', () => {
    render(
      <ExpandableList
        label="Related instruments"
        total={12}
        visible={listNode('Item', RELATED_VISIBLE_LIMIT)}
        rest={listNode('Rest', 4)}
      />,
    );
    expect(screen.queryAllByRole('listitem')).toHaveLength(RELATED_VISIBLE_LIMIT);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12 related' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(RELATED_VISIBLE_LIMIT);
    expect(screen.queryByText('Rest 0')).toBeNull();
  });

  it('wires the expander to its own list through aria-controls and labels the list', () => {
    render(
      <ExpandableList
        label="Related instruments"
        total={10}
        visible={listNode('Item', RELATED_VISIBLE_LIMIT)}
        rest={listNode('Rest', 2)}
      />,
    );
    const button = screen.getByRole('button', { name: 'Show all 10 related' });
    const list = screen.getByRole('list', { name: 'Related instruments' });
    expect(button).toHaveAttribute('aria-controls', list.id);
    expect(list.id).not.toBe('');
  });

  it('gives two lists on one page distinct ids so each expander controls only its own list', () => {
    render(
      <div>
        <ExpandableList label="First" total={10} visible={listNode('A', RELATED_VISIBLE_LIMIT)} rest={listNode('A', 2)} />
        <ExpandableList label="Second" total={10} visible={listNode('B', RELATED_VISIBLE_LIMIT)} rest={listNode('B', 2)} />
      </div>,
    );
    const [firstButton, secondButton] = screen.getAllByRole('button');
    const [firstList, secondList] = screen.getAllByRole('list');
    expect(firstButton).toHaveAttribute('aria-controls', firstList.id);
    expect(secondButton).toHaveAttribute('aria-controls', secondList.id);
    expect(firstList.id).not.toBe(secondList.id);
  });

  it('renders a submit-safe button type', () => {
    render(
      <ExpandableList label="Related" total={9} visible={listNode('Item', RELATED_VISIBLE_LIMIT)} rest={listNode('Rest', 1)} />
    );
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });

  it('server-renders the collapsed state: visible items and the expander, without the rest', () => {
    const html = renderToStaticMarkup(
      <ExpandableList label="Related instruments" total={11} visible={listNode('Item', RELATED_VISIBLE_LIMIT)} rest={listNode('Rest', 3)} />,
    );
    expect(html.match(/<li/g)).toHaveLength(RELATED_VISIBLE_LIMIT);
    expect(html).not.toContain('Rest 0');
    expect(html).toContain('Show all 11 related');
    expect(html).toContain('aria-expanded="false"');
  });
});