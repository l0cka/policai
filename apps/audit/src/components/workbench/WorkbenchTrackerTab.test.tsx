// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackerRow } from '@/lib/analytics';
import { buildDemoAssessmentDetail } from '@/lib/demo-workspace';
import { READINESS_STATUS_META } from '@/lib/taxonomy';
import { AssessmentWorkbench } from './AssessmentWorkbench';
import { WorkbenchTrackerTab, type TrackerFilterState } from './WorkbenchTrackerTab';

function renderStatic(mode: 'workspace' | 'demo') {
  return renderToStaticMarkup(
    <AssessmentWorkbench
      mode={mode}
      orgName="Harbour Legal"
      actorRole="auditor"
      actorEmail="auditor@example.com.au"
      detail={buildDemoAssessmentDetail({ catalog: null })}
      initialTab="tracker"
    />,
  );
}

describe('obligation tracker rows', () => {
  const html = renderStatic('workspace');
  const rows = html.split('<tr').slice(2);

  it('renders one row per tracked obligation inside the named register table', () => {
    expect(html).toContain('aria-label="Obligation workbench register"');
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      expect(row).toContain('class="wb-row-trigger"');
      expect(row).toContain('class="status-pill');
      expect(row).toMatch(/class="priority-tag priority-tag--(critical|high|medium|low)"/);
      expect(row).toContain('<span>Source</span>');
    }
  });

  it('shows readiness with the unchanged taxonomy labels', () => {
    const shortLabels = Object.values(READINESS_STATUS_META).map((meta) => meta.shortLabel);
    const shown = [...html.matchAll(/class="status-pill[^"]*"[^>]*>.*?<span>([^<]+)<\/span><\/span>/g)].map(
      (match) => match[1],
    );
    expect(shown.length).toBe(rows.length);
    for (const label of shown) expect(shortLabels).toContain(label);
  });

  it('links the breadcrumb back to the workspace list only in a real workspace', () => {
    expect(html).toContain('<a href="/workspaces">Harbour Legal</a>');
    expect(renderStatic('demo')).not.toContain('href="/workspaces"');
  });

  it('keeps the tab names and the legal-advice notice', () => {
    for (const tab of ['Overview', 'Obligation tracker', 'Gaps and remediation', 'Audit trail']) {
      expect(html).toContain(`<span>${tab}</span>`);
    }
    expect(html).toContain('It does not provide legal advice or');
  });
});

const DEFAULT_FILTERS: TrackerFilterState = {
  search: '',
  status: 'all',
  jurisdiction: 'all',
  legalForce: 'all',
  modality: 'all',
  theme: 'all',
  priority: 'all',
  owner: 'all',
  dueWindow: 'all',
  sortMode: 'default',
};

function makeRow(key: string, title: string, actor: string): TrackerRow {
  return {
    key,
    obligationId: `obligation-${key}`,
    policyId: 'policy-privacy',
    isInstrumentLevel: false,
    policy: {
      id: 'policy-privacy',
      title,
      jurisdiction: 'federal',
      type: 'act',
      status: 'in_force',
      themes: [],
      sourceUrl: 'https://www.legislation.gov.au/example',
      revisionHash: 'revision-hash',
      sourceContentHash: 'content-hash',
    },
    ruleScope: null,
    obligation: null,
    response: null,
    activeDriftEvent: null,
    jurisdiction: 'federal',
    legalForce: 'binding',
    modality: 'must',
    themes: [],
    actor,
    action: 'keep records',
    quote: 'must keep records',
    locator: 'section 5',
    sourceUrl: 'https://www.legislation.gov.au/example',
    sourceContentHash: 'content-hash',
    conditions: [],
    exceptions: [],
    topics: [],
    readinessStatus: 'not_assessed',
    priority: 'high',
    controlRef: null,
    ownerName: null,
    dueDate: null,
    remediationPlan: '',
    controlNotes: '',
    isOverdue: false,
  };
}

function TrackerHarness({
  rows,
  initialFilters,
}: {
  rows: readonly TrackerRow[];
  initialFilters?: Partial<TrackerFilterState>;
}) {
  const [filters, setFilters] = useState<TrackerFilterState>({
    ...DEFAULT_FILTERS,
    ...initialFilters,
  });
  return (
    <WorkbenchTrackerTab
      assessmentId="assessment-search"
      mode="workspace"
      canEdit={false}
      todayDate="2026-12-06"
      trackerRows={rows}
      filters={filters}
      onUpdateFilters={(patch) => setFilters((current) => ({ ...current, ...patch }))}
      onResetFilters={() => setFilters(DEFAULT_FILTERS)}
      onOpenRow={() => {}}
      onBulkApply={async () => ({ updatedCount: 0 })}
    />
  );
}

const SEARCH_ROWS: readonly TrackerRow[] = [
  makeRow('row-privacy', 'Privacy Act records', 'OAIC'),
  makeRow('row-consumer', 'Consumer Act disclosures', 'ACCC'),
];

describe('obligation search clear affordance', () => {
  afterEach(cleanup);

  it('shows the clear button only while the search field holds text', () => {
    render(<TrackerHarness rows={SEARCH_ROWS} />);
    expect(screen.queryByLabelText('Clear obligation search')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search obligations'), {
      target: { value: 'privacy' },
    });
    expect(screen.getByLabelText('Clear obligation search')).toBeTruthy();
  });

  it('clears the search and returns focus to the input on clear-button click', () => {
    render(<TrackerHarness rows={SEARCH_ROWS} initialFilters={{ search: 'privacy' }} />);
    const input = screen.getByLabelText<HTMLInputElement>('Search obligations');
    input.focus();
    fireEvent.click(screen.getByLabelText('Clear obligation search'));
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });

  it('clears on Escape while text remains focused, and blurs only when already empty', () => {
    render(<TrackerHarness rows={SEARCH_ROWS} initialFilters={{ search: 'privacy' }} />);
    const input = screen.getByLabelText<HTMLInputElement>('Search obligations');
    input.focus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.activeElement).not.toBe(input);
  });
});

describe('obligation count live region', () => {
  afterEach(cleanup);

  it('announces the filtered count politely and updates it as the search narrows', () => {
    render(<TrackerHarness rows={SEARCH_ROWS} initialFilters={{ search: 'privacy act' }} />);
    const count = screen.getByText(/Showing 1 of 2 obligations/);
    expect(count.getAttribute('aria-live')).toBe('polite');
    fireEvent.change(screen.getByLabelText('Search obligations'), {
      target: { value: 'act' },
    });
    expect(screen.getByText(/Showing 2 of 2 obligations/)).toBeTruthy();
  });
});
