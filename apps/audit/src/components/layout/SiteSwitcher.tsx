import { CURRENT_SITE, POLICAI_SITES } from '@/components/layout/site-copy';

export function SiteSwitcher() {
  const activeSite = POLICAI_SITES.find((site) => site.key === CURRENT_SITE) ?? POLICAI_SITES[2];

  return (
    <div className="site-switcher-wrap">
      <nav aria-label="Policai sites" className="site-switcher">
        {POLICAI_SITES.map((site) => (
          <a
            key={site.key}
            href={site.href}
            title={site.description}
            aria-label={`${site.label} — ${site.description}`}
            aria-current={site.key === CURRENT_SITE ? 'true' : undefined}
            className="site-switcher-item"
          >
            {site.label}
          </a>
        ))}
      </nav>
      <p className="site-switcher-caption">{activeSite.description}</p>
    </div>
  );
}
