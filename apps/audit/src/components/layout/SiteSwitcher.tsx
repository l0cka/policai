import { CURRENT_SITE, POLICAI_SITES } from '@/components/layout/site-copy';

export function SiteSwitcher() {
  return (
    <nav aria-label="Policai sites" className="site-switcher">
      {POLICAI_SITES.map((site) => (
        <a
          key={site.key}
          href={site.href}
          aria-current={site.key === CURRENT_SITE ? 'true' : undefined}
          className="site-switcher-item"
        >
          {site.label}
        </a>
      ))}
    </nav>
  );
}
