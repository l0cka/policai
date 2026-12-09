// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_FALLBACK_CATALOG } from '@/lib/demo-workspace';
import { buildAuditPackDocument } from '@/lib/export-pack';
import { PackExplorer } from './PackExplorer';

vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return {
    default: (props: {
      href: string;
      className?: string;
      children?: import('react').ReactNode;
    }) => createElement('a', props),
  };
});

function buildDoc() {
  return buildAuditPackDocument({
    catalog: DEMO_FALLBACK_CATALOG,
    scope: {
      packKind: 'organisation_pack',
      audiences: [],
      jurisdictions: [],
      policyIds: [],
      themes: [],
    },
    preparedFor: 'gc@harbour.com.au',
    packTitle: 'Harbour Privacy Pack',
    generatedAt: '2026-12-04T00:00:00.000Z',
  });
}

function renderExplorer() {
  const doc = buildDoc();
  expect(doc.obligations.length).toBeGreaterThan(0);
  render(
    <PackExplorer
      token="tok_test123456"
      document={doc}
      packKind="organisation_pack"
      purchaserEmail="gc@harbour.com.au"
      createdAt="2026-12-04T00:00:00.000Z"
      expiresAt="2027-03-04T00:00:00.000Z"
      creditPromoCode={null}
      creditExpiresAt="2027-01-03T00:00:00.000Z"
    />,
  );
  return doc;
}

function viewTab(label: RegExp) {
  return screen.getByRole('tab', { name: label });
}

describe('PackExplorer view switcher tablist', () => {
  afterEach(cleanup);

  it('marks the default view selected with a roving tabindex and exposes the linked tabpanel', () => {
    renderExplorer();
    const obligationsTab = viewTab(/Structured obligations/);
    const instrumentsTab = viewTab(/All instruments in scope/);

    expect(screen.getByRole('tablist', { name: 'Explorer view mode' })).toBeTruthy();
    expect(obligationsTab.getAttribute('aria-selected')).toBe('true');
    expect(instrumentsTab.getAttribute('aria-selected')).toBe('false');
    expect(obligationsTab.tabIndex).toBe(0);
    expect(instrumentsTab.tabIndex).toBe(-1);
    expect(obligationsTab.getAttribute('aria-controls')).toBe('pack-panel-obligations');
    expect(instrumentsTab.getAttribute('aria-controls')).toBe('pack-panel-instruments');

    const panel = document.getElementById('pack-panel-obligations');
    expect(panel?.getAttribute('role')).toBe('tabpanel');
    expect(panel?.getAttribute('aria-labelledby')).toBe('pack-tab-obligations');
    expect(document.getElementById('pack-panel-instruments')).toBeNull();
  });

  it('switches views and moves focus with arrow keys, wrapping at both ends, and Home/End', () => {
    renderExplorer();
    const obligationsTab = viewTab(/Structured obligations/);
    const instrumentsTab = viewTab(/All instruments in scope/);

    fireEvent.keyDown(obligationsTab, { key: 'ArrowRight' });
    expect(instrumentsTab.getAttribute('aria-selected')).toBe('true');
    expect(obligationsTab.getAttribute('aria-selected')).toBe('false');
    expect(instrumentsTab.tabIndex).toBe(0);
    expect(document.activeElement).toBe(instrumentsTab);
    const instrumentsPanel = document.getElementById('pack-panel-instruments');
    expect(instrumentsPanel?.getAttribute('role')).toBe('tabpanel');
    expect(instrumentsPanel?.getAttribute('aria-labelledby')).toBe('pack-tab-instruments');

    fireEvent.keyDown(instrumentsTab, { key: 'ArrowRight' });
    expect(obligationsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(obligationsTab);

    fireEvent.keyDown(obligationsTab, { key: 'ArrowLeft' });
    expect(instrumentsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(instrumentsTab);

    fireEvent.keyDown(instrumentsTab, { key: 'Home' });
    expect(obligationsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(obligationsTab);

    fireEvent.keyDown(obligationsTab, { key: 'End' });
    expect(instrumentsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(instrumentsTab);
  });

  it('selects a view on click and keeps the tab semantics in sync', () => {
    renderExplorer();
    const obligationsTab = viewTab(/Structured obligations/);
    const instrumentsTab = viewTab(/All instruments in scope/);

    fireEvent.click(instrumentsTab);
    expect(instrumentsTab.getAttribute('aria-selected')).toBe('true');
    expect(obligationsTab.getAttribute('aria-selected')).toBe('false');
    expect(document.getElementById('pack-panel-instruments')).toBeTruthy();
  });
});

describe('PackExplorer search clearing', () => {
  afterEach(cleanup);

  it('shows the clear button only while text is present, then clears and refocuses the input', () => {
    renderExplorer();
    const input = screen.getByLabelText<HTMLInputElement>('Search obligations and instruments');
    expect(screen.queryByLabelText('Clear pack search')).toBeNull();

    fireEvent.change(input, { target: { value: 'privacy' } });
    const clearButton = screen.getByLabelText('Clear pack search');
    input.focus();
    fireEvent.click(clearButton);
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(screen.queryByLabelText('Clear pack search')).toBeNull();
  });

  it('clears on Escape while text remains focused, and blurs only when already empty', () => {
    renderExplorer();
    const input = screen.getByLabelText<HTMLInputElement>('Search obligations and instruments');
    fireEvent.change(input, { target: { value: 'privacy' } });
    input.focus();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.activeElement).not.toBe(input);
  });
});

describe('PackExplorer result count live region', () => {
  afterEach(cleanup);

  it('announces the filtered count politely and updates it as the search narrows', () => {
    renderExplorer();
    const liveCount = document.querySelector('.pack-filter-status [aria-live="polite"]');
    expect(liveCount?.getAttribute('aria-live')).toBe('polite');
    expect(liveCount?.textContent).toMatch(/^Showing \d+ of \d+ structured obligations$/);

    fireEvent.change(screen.getByLabelText('Search obligations and instruments'), {
      target: { value: 'zzz-no-such-term' },
    });
    const narrowed = document.querySelector('.pack-filter-status [aria-live="polite"]');
    expect(narrowed?.textContent).toMatch(/^Showing 0 of \d+ structured obligations$/);
  });
});