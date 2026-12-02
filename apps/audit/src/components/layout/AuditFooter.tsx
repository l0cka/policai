import Link from 'next/link';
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
      { href: 'https://policai.org/coverage', label: 'Coverage Matrix', external: true },
      { href: 'https://policai.org/courts', label: 'Courts Register', external: true },
      { href: 'https://a2j.policai.org', label: 'Policai A2J', external: true },
    ],
  },
  {
    label: 'Governance',
    links: [
      { href: 'https://policai.org/about', label: 'Trust Model & Sources', external: true },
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
          <p>
            Audit-readiness and record-keeping infrastructure, not legal advice. Readiness statuses
            record internal evidence and human attestations; verify primary official instruments for
            scope, commencement, and current obligations.
          </p>
          <p className="footer-provenance">
            SOURCE PROVENANCE · PINNED SHA-256 SNAPSHOTS FROM POLICAI.ORG
          </p>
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
                    className="footer-link underline-grow"
                  >
                    {item.label}
                  </a>
                ) : (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="footer-link underline-grow"
                  >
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
