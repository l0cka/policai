import Link from 'next/link';
import { LEGAL_BOUNDARY_NOTE } from '@/components/layout/site-copy';
import { ThemeToggle } from '@/components/layout/ThemeToggle';

interface FooterLinkItem {
  href: string;
  label: string;
  external?: boolean;
  inSidebar?: boolean;
}

const FOOTER_GROUPS: Array<{ label: string; links: FooterLinkItem[] }> = [
  {
    label: 'Audit',
    links: [
      { href: '/demo', label: 'Sample workspace', inSidebar: true },
      { href: '/pack', label: 'Organisation audit pack', inSidebar: true },
      { href: '/pack?pack=court', label: 'Court AI pack' },
      { href: '/workspaces', label: 'Your workspaces', inSidebar: true },
      { href: '/login', label: 'Sign in', inSidebar: true },
    ],
  },
  {
    label: 'Policai',
    links: [
      { href: 'https://policai.org', label: 'Policy register', external: true, inSidebar: true },
      { href: 'https://policai.org/guides', label: 'Sector guides', external: true },
      { href: 'https://policai.org/rule-finder', label: 'Rule finder', external: true },
      { href: 'https://policai.org/search', label: 'Clause search', external: true },
      { href: 'https://policai.org/this-week', label: 'This week', external: true },
      { href: 'https://policai.org/coverage', label: 'Coverage map', external: true },
      { href: 'https://policai.org/courts', label: 'Courts', external: true },
      { href: 'https://a2j.policai.org', label: 'Policai A2J', external: true, inSidebar: true },
    ],
  },
  {
    label: 'Governance',
    links: [
      { href: 'https://policai.org/methodology', label: 'Methodology', external: true },
      { href: 'https://policai.org/status', label: 'Source status', external: true },
      {
        href: 'https://policai.org/data/audit-catalog.json',
        label: 'Verified catalog JSON',
        external: true,
      },
      { href: 'https://github.com/l0cka/policai', label: 'GitHub', external: true },
    ],
  },
  {
    label: 'Legal',
    links: [
      { href: '/terms', label: 'Terms' },
      { href: '/privacy', label: 'Privacy policy' },
      { href: '/disclaimer', label: 'Disclaimer and acceptable use' },
      { href: '/refunds', label: 'Refunds and pack credit' },
    ],
  },
];

const AUDIT_BETA_LINKS: FooterLinkItem[] = [
  { href: '/', label: 'Coming soon', inSidebar: true },
  { href: '/demo', label: 'Sample workspace', inSidebar: true },
  { href: '/pack/sample', label: 'Sample board brief', inSidebar: true },
  { href: '/#beta-access', label: 'Beta access' },
];

export function AuditFooter({ betaLocked = false }: { betaLocked?: boolean }) {
  const groups = betaLocked
    ? FOOTER_GROUPS.map((group) =>
        group.label === 'Audit' ? { ...group, links: AUDIT_BETA_LINKS } : group,
      )
    : FOOTER_GROUPS;

  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-colophon">
          <p>{LEGAL_BOUNDARY_NOTE}</p>
          <p>Every obligation is pinned to a SHA-256 snapshot from policai.org.</p>
          <div>
            <ThemeToggle label="Colour theme, footer" />
          </div>
        </div>

        <nav aria-label="Footer" className="footer-nav">
          {groups.map((group) => (
            <div key={group.label} className="footer-group">
              <p className="footer-group-title">{group.label}</p>
              {group.links.map((item) => {
                const className = item.inSidebar
                  ? 'footer-link footer-link--in-sidebar'
                  : 'footer-link';
                return item.external ? (
                  <a
                    key={item.href}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={className}
                  >
                    {item.label}
                  </a>
                ) : (
                  <Link key={item.href} href={item.href} className={className}>
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
