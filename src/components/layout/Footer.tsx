import Link from 'next/link';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { formatCollectedAt } from '@/lib/collection-strip';
import { A2J_URL, ABOUT_SECTION, PRIMARY_SECTIONS, type NavLink } from '@/lib/site-nav';

type FooterLink = NavLink & { external?: boolean; file?: boolean };

const [register, updates, ...sections] = PRIMARY_SECTIONS;

const groups: Array<{ label: string; links: FooterLink[] }> = [
  { label: register.label, links: [...register.views] },
  { label: updates.label, links: [...updates.views, { href: '/feed.xml', label: 'RSS', file: true }] },
  { label: 'Sections', links: sections.map(({ href, label }) => ({ href, label })) },
  {
    label: ABOUT_SECTION.label,
    links: [
      ...ABOUT_SECTION.views,
      { href: '/api/policies', label: 'API', file: true },
      { href: 'https://github.com/l0cka/policai', label: 'GitHub', external: true },
      { href: 'https://github.com/l0cka/policai/issues', label: 'Feedback', external: true },
      { href: A2J_URL, label: 'Policai A2J' },
    ],
  },
];

const linkClass =
  'underline-grow transition-colors duration-[var(--dur-fast)] hover:text-foreground pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center';

export function Footer({ collectedAt }: { collectedAt: string | null }) {
  return (
    <footer className="border-t-2 border-[var(--rule-heavy)] bg-muted/35">
      <div className="container mx-auto grid gap-8 px-4 pb-24 pt-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12 lg:px-8">
        <div className="flex max-w-md flex-col gap-3 border-b border-[var(--rule-hair)] pb-6 text-xs leading-5 text-muted-foreground lg:border-b-0 lg:border-r lg:pb-0 lg:pr-8">
          <p>
            An open register of Australian AI policy for practitioners. Every
            record is checked against its official source, and the data is
            versioned in Git.
          </p>
          <p>
            A register, not legal advice. Check the official document for
            scope, commencement and current obligations.
          </p>
          <p className="font-mono text-[10px] tracking-[0.04em]">{formatCollectedAt(collectedAt)}</p>
          <ThemeToggle className="mt-2 self-start" />
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-6 text-xs sm:grid-cols-4">
          {groups.map((group) => (
            <div key={group.label} className="flex flex-col gap-2.5 pointer-coarse:gap-0">
              <p className="page-eyebrow text-foreground/80">{group.label}</p>
              {group.links.map((link) =>
                link.file || link.href.startsWith('http') ? (
                  <a
                    key={link.href}
                    href={link.href}
                    {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    className={`${linkClass} self-start text-muted-foreground`}
                  >
                    {link.label}
                  </a>
                ) : (
                  <Link key={link.href} href={link.href} className={`${linkClass} self-start text-muted-foreground`}>
                    {link.label}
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
