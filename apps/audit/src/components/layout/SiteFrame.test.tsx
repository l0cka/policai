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
    expect(html).toContain('href="https://policai.org/methodology"');
  });

  it('puts the Policai site switcher under the wordmark with Audit current', () => {
    const sidebar = html.slice(html.indexOf('class="app-sidebar"'), html.indexOf('</aside>'));
    const switcher = sidebar.match(/<nav aria-label="Policai sites"[^>]*>(.*?)<\/nav>/)?.[1] ?? '';
    const segments = [...switcher.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map((match) => ({
      attrs: match[1],
      label: match[2],
    }));
    expect(segments.map((segment) => segment.label)).toEqual(['Register', 'A2J', 'Audit']);
    expect(segments.map((segment) => segment.attrs.match(/href="([^"]+)"/)?.[1])).toEqual([
      'https://policai.org',
      'https://a2j.policai.org',
      'https://audit.policai.org',
    ]);
    expect(segments.filter((segment) => segment.attrs.includes('aria-current="true"'))).toHaveLength(1);
    expect(segments[2].attrs).toContain('aria-current="true"');
    expect(sidebar.indexOf('aria-label="Policai sites"')).toBeLessThan(
      sidebar.indexOf('aria-label="Primary"'),
    );
  });

  it('drops the outbound register links from the sidebar', () => {
    const sidebar = html.slice(html.indexOf('class="app-sidebar"'), html.indexOf('</aside>'));
    expect(sidebar).not.toContain('Public Register');
    expect(sidebar).not.toContain('Rule Finder');
    expect(sidebar).not.toContain('Clause Search');
    expect(sidebar).not.toContain('target="_blank"');
  });

  it('includes canonical suite descriptors on the site switcher and links to sector guides in the footer', () => {
    expect(html).toContain('title="Public AI rules register"');
    expect(html).toContain('title="Access to justice radar"');
    expect(html).toContain('title="Private audit packs &amp; workspaces"');
    expect(html).toContain('href="https://policai.org/guides"');
  });

  it('shows Your workspaces instead of Sign in in the sidebar footer when signed in', () => {
    const signedOutFoot = html.slice(html.indexOf('class="app-sidebar-foot"'), html.indexOf('</aside>'));
    expect(signedOutFoot).toContain('href="/login"');
    expect(signedOutFoot).toContain('Sign in');

    const signedInHtml = renderToStaticMarkup(
      <SiteFrame isSignedIn={true}>
        <p>content</p>
      </SiteFrame>,
    );
    const signedInFoot = signedInHtml.slice(
      signedInHtml.indexOf('class="app-sidebar-foot"'),
      signedInHtml.indexOf('</aside>'),
    );
    expect(signedInFoot).toContain('href="/workspaces"');
    expect(signedInFoot).toContain('Your workspaces');
    expect(signedInFoot).not.toContain('Sign in');
  });
});
