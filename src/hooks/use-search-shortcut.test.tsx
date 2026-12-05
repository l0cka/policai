import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it } from 'vitest';
import { useSearchShortcut } from '@/hooks/use-search-shortcut';

function SearchHarness() {
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef);
  return (
    <div>
      <input ref={searchRef} aria-label="Search" />
      <input aria-label="Other field" />
      <div role="textbox" contentEditable aria-label="Notes" />
      <div role="dialog">
        <button type="button">Dialog action</button>
      </div>
    </div>
  );
}

function UnmountedHarness() {
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef);
  return null;
}

const MODIFIER_CASES: Array<[string, { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }]> = [
  ['ctrl', { ctrlKey: true }],
  ['meta', { metaKey: true }],
  ['alt', { altKey: true }],
];

it('focuses the search input and swallows the key when / is pressed on the page', () => {
  render(<SearchHarness />);
  expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(false);
  expect(screen.getByLabelText('Search')).toHaveFocus();
});

it('leaves / alone while typing in another field', () => {
  render(<SearchHarness />);
  const other = screen.getByLabelText('Other field');
  other.focus();
  expect(fireEvent.keyDown(other, { key: '/' })).toBe(true);
  expect(other).toHaveFocus();
  expect(screen.getByLabelText('Search')).not.toHaveFocus();
});

it('leaves / alone while typing in a contenteditable region', () => {
  render(<SearchHarness />);
  const notes = screen.getByLabelText('Notes');
  notes.focus();
  expect(fireEvent.keyDown(notes, { key: '/' })).toBe(true);
  expect(screen.getByLabelText('Search')).not.toHaveFocus();
});

it('leaves / alone inside an open dialog', () => {
  render(<SearchHarness />);
  const action = screen.getByRole('button', { name: 'Dialog action' });
  action.focus();
  expect(fireEvent.keyDown(action, { key: '/' })).toBe(true);
  expect(screen.getByLabelText('Search')).not.toHaveFocus();
});

it.each(MODIFIER_CASES)('passes / through with %s held', (_name, modifiers) => {
  render(<SearchHarness />);
  expect(fireEvent.keyDown(document.body, { key: '/', ...modifiers })).toBe(true);
  expect(screen.getByLabelText('Search')).not.toHaveFocus();
});

it('focuses the search input when Ctrl+K is pressed on the page', () => {
  render(<SearchHarness />);
  expect(fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })).toBe(false);
  expect(screen.getByLabelText('Search')).toHaveFocus();
});

it('focuses the search input when Cmd+K is pressed on the page', () => {
  render(<SearchHarness />);
  expect(fireEvent.keyDown(document.body, { key: 'K', metaKey: true })).toBe(false);
  expect(screen.getByLabelText('Search')).toHaveFocus();
});

it('leaves Ctrl+K alone while typing in another field', () => {
  render(<SearchHarness />);
  const other = screen.getByLabelText('Other field');
  other.focus();
  expect(fireEvent.keyDown(other, { key: 'k', ctrlKey: true })).toBe(true);
  expect(other).toHaveFocus();
  expect(screen.getByLabelText('Search')).not.toHaveFocus();
});

it('leaves Ctrl+K alone inside an open dialog', () => {
  render(<SearchHarness />);
  const action = screen.getByRole('button', { name: 'Dialog action' });
  action.focus();
  expect(fireEvent.keyDown(action, { key: 'k', ctrlKey: true })).toBe(true);
  expect(screen.getByLabelText('Search')).not.toHaveFocus();
});

it('passes other modifier chords through', () => {
  render(<SearchHarness />);
  expect(fireEvent.keyDown(document.body, { key: 'j', ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(document.body, { key: 'k', altKey: true })).toBe(true);
  expect(screen.getByLabelText('Search')).not.toHaveFocus();
});

it('ignores other keys', () => {
  render(<SearchHarness />);
  expect(fireEvent.keyDown(document.body, { key: 'j' })).toBe(true);
  expect(screen.getByLabelText('Search')).not.toHaveFocus();
});

it('does nothing when the search input is not mounted', () => {
  render(<UnmountedHarness />);
  expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(true);
});

it('stops listening after unmount', () => {
  const { unmount } = render(<SearchHarness />);
  unmount();
  expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(true);
});