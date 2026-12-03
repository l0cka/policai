import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SiteFrame } from './SiteFrame';

describe('site shell', () => {
  const html = renderToStaticMarkup(
    <SiteFrame>
      <p>content</p>
    </SiteFrame>,
  );

  it('uses the shared Policai sidebar and rounded panel shell', () => {
    expect(html).toContain('class="app-shell"');
    expect(html).toContain('class="app-sidebar"');
    expect(html).toContain('class="app-panel"');
    expect(html).toContain('aria-label="Site"');
    expect(html).toContain('href="/pack"');
    expect(html).toContain('href="/demo"');
    expect(html).toContain('href="/workspaces"');
    expect(html).toContain('href="https://policai.org/search"');
    expect(html).toContain('href="https://policai.org/methodology"');
  });
});
