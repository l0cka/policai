import Link from 'next/link';
import { LEGAL_BOUNDARY_NOTE } from '@/components/layout/site-copy';
import { ThemeToggle } from '@/components/layout/ThemeToggle';

interface FooterLinkItem {
  href: string;
  label: string;
  external?: boolean;
}

const FOOTER_GROUPS: Array<{ label: string; links: FooterLinkItem[] }> = [
  {
    label: 'Audit',
    links: [
      { href: '/pack', label: 'Organisation Audit Pack' },
      { href: '/pack?pack=court', label: 'Court AI Pack' },
      { href: '/demo', label: 'Interactive Demo' },
      { href: '/workspaces', label: 'Enterprise Workspaces' },
      { href: '/login', label: 'Sign in' },
    ],
  },
  {
    label: 'Public Policai',
    links: [
      { href: 'https://policai.org', label: 'Policy Register', external: true },
      { href: 'https://policai.org/rule-finder', label: 'Rule Finder', external: true },
      { href: 'https://policai.org/search', label: 'Clause Search', external: true },
      { href: 'https://policai.org/this-week', label: 'This Week', external: true },
      { href: 'https://policai.org/coverage', label: 'Coverage Map', external: true },
      { href: 'https://policai.org/courts', label: 'Courts Register', external: true },
      { href: 'https://a2j.policai.org', label: 'Policai A2J', external: true },
    ],
  },
  {
    label: 'Governance',
    links: [
      { href: 'https://policai.org/methodology', label: 'Methodology & Trust', external: true },
      { href: 'https://policai.org/status', label: 'Collection Status', external: true },
      {
        href: 'https://policai.org/data/audit-catalog.json',
        label: 'Verified Catalog JSON',
        external: true,
      },
      { href: 'https://github.com/l0cka/policai', label: 'GitHub', external: true },
    ],
  },
];

export function AuditFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-colophon">
          <p>
            Policai Audit provides structured Australian AI obligation registers, evidence
            workbenches, and cryptographic regulatory drift tracking built on Policai&apos;s
            verified public register.
          </p>
          <p>{LEGAL_BOUNDARY_NOTE}</p>
          <p>Source provenance · Pinned SHA-256 snapshots from policai.org</p>
          <div>
            <ThemeToggle label="Colour theme, footer" />
          </div>
        </div>

        <nav aria-label="Footer" className="footer-nav">
          {FOOTER_GROUPS.map((group) => (
            <div key={group.label} className="footer-group">
              <p className="footer-group-title">{group.label}</p>
              {group.links.map((item) =>
                item.external ? (
                  <a
                    key={item.href}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="footer-link"
                  >
                    {item.label}
                  </a>
                ) : (
                  <Link key={item.href} href={item.href} className="footer-link">
                    {item.label}
                  </Link>
                ),
              )}
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
