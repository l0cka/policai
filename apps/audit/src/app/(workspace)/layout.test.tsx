import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LEGAL_BOUNDARY_NOTE } from '@/components/layout/site-copy';
import WorkspaceLayout from './layout';

describe('workspace shell', () => {
  const html = renderToStaticMarkup(
    <WorkspaceLayout>
      <p>content</p>
    </WorkspaceLayout>,
  );

  it('renders the sidebar with the site switcher, workspace navigation and sign-out', () => {
    expect(html).toContain('aria-label="Workspace"');
    const assessmentsLink = [...html.matchAll(/<a [^>]*>Assessments<\/a>/g)].map((match) => match[0]);
    expect(assessmentsLink.length).toBeGreaterThan(0);
    for (const tag of assessmentsLink) expect(tag).toContain('aria-current="page"');
    expect(html).toMatch(/<nav aria-label="Policai sites"[^>]*>.*aria-current="true"[^>]*>Audit<\/a>/);
    expect(html).not.toContain('Policai register');
    expect(html).not.toContain('Clause search');
    expect(html).toMatch(/<form action="\/api\/auth\/logout" method="POST"><button type="submit"[^>]*>Sign out<\/button>/);
  });

  it('offers the slim top bar menu control for narrow screens', () => {
    expect(html).toContain('aria-label="Open menu"');
    expect(html).toContain('aria-expanded="false"');
  });

  it('puts the content in the main landmark and keeps the legal boundary', () => {
    expect(html).toContain('<main id="main-content" class="app-main"><p>content</p></main>');
    expect(html).toContain(LEGAL_BOUNDARY_NOTE);
  });
});
