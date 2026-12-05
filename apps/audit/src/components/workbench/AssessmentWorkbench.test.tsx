import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildDemoAssessmentDetail } from '@/lib/demo-workspace';
import { AssessmentWorkbench } from './AssessmentWorkbench';
import {
  parseInitialTab,
  VALID_TABS,
  WORKBENCH_TAB_ORDER,
  type WorkbenchTab,
} from './workbench-tabs';

function render(initialTab?: WorkbenchTab) {
  return renderToStaticMarkup(
    <AssessmentWorkbench
      mode="workspace"
      orgName="Harbour Legal"
      actorRole="auditor"
      actorEmail="auditor@example.com.au"
      detail={buildDemoAssessmentDetail({ catalog: null })}
      initialTab={initialTab}
    />,
  );
}

function tabButtons(html: string) {
  return html.split('role="tab"').slice(1).map((chunk) => chunk.slice(0, 700));
}

function tablist(html: string) {
  const start = html.indexOf('role="tablist"');
  return html.slice(start, html.indexOf('</nav>', start));
}

describe('workbench tablist', () => {
  const html = render();
  const bar = tablist(html);

  it('renders one tab per view with exactly one selected and tabbable stop', () => {
    const buttons = tabButtons(bar);
    expect(buttons.length).toBe(WORKBENCH_TAB_ORDER.length);
    expect(bar.match(/aria-selected="true"/g)?.length).toBe(1);
    expect(bar.match(/tabindex="0"/g)?.length).toBe(1);
    expect(bar.match(/tabindex="-1"/g)?.length).toBe(WORKBENCH_TAB_ORDER.length - 1);
    for (const chunk of buttons) {
      expect(chunk).toContain('aria-controls="');
    }
  });

  it('labels the active panel with its tab id and points every tab at its panel', () => {
    expect(html.match(/role="tabpanel"/g)?.length).toBe(1);
    const overviewTabId = /id="([^"]*-tab-overview)"/.exec(bar)?.[1];
    expect(overviewTabId).toBeDefined();
    const overviewPanelId = overviewTabId!.replace('-tab-overview', '-panel-overview');
    expect(bar).toContain(`aria-controls="${overviewPanelId}"`);
    expect(html).toMatch(new RegExp(`role="tabpanel"[^>]*aria-labelledby="${overviewTabId}"`));
    for (const tab of WORKBENCH_TAB_ORDER) {
      expect(bar).toContain(`-panel-${tab}"`);
    }
  });

  it('moves the single tab stop and panel labelling when another view is active', () => {
    const trackerHtml = render('tracker');
    const trackerBar = tablist(trackerHtml);
    expect(trackerBar.match(/aria-selected="true"/g)?.length).toBe(1);
    expect(trackerBar.match(/tabindex="0"/g)?.length).toBe(1);
    const trackerTabId = /id="([^"]*-tab-tracker)"/.exec(trackerBar)?.[1];
    expect(trackerTabId).toBeDefined();
    expect(trackerHtml).toMatch(
      new RegExp(`role="tabpanel"[^>]*aria-labelledby="${trackerTabId}"`),
    );
  });

  it('keeps the tablist named for screen readers', () => {
    expect(bar).toContain('role="tablist"');
    expect(bar).toContain('aria-label="Assessment views"');
  });
});

describe('workbench tab order and initial tab', () => {
  it('covers every valid tab exactly once in display order', () => {
    expect(WORKBENCH_TAB_ORDER.length).toBe(VALID_TABS.size);
    for (const tab of VALID_TABS) {
      expect(WORKBENCH_TAB_ORDER).toContain(tab);
    }
  });

  it('falls back to the first tab for unknown or missing values', () => {
    expect(parseInitialTab('nonsense')).toBe(WORKBENCH_TAB_ORDER[0]);
    expect(parseInitialTab(undefined)).toBe(WORKBENCH_TAB_ORDER[0]);
    expect(parseInitialTab(['gaps'])).toBe('gaps');
  });
});