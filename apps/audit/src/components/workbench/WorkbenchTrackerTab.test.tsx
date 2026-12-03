import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildDemoAssessmentDetail } from '@/lib/demo-workspace';
import { READINESS_STATUS_META } from '@/lib/taxonomy';
import { AssessmentWorkbench } from './AssessmentWorkbench';

function render(mode: 'workspace' | 'demo') {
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
  const html = render('workspace');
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
    expect(render('demo')).not.toContain('href="/workspaces"');
  });

  it('keeps the tab names and the legal-advice notice', () => {
    for (const tab of ['Overview', 'Obligation Tracker', 'Gaps &amp; Remediation', 'Audit Trail']) {
      expect(html).toContain(`<span>${tab}</span>`);
    }
    expect(html).toContain('It does not provide legal advice or');
  });
});
