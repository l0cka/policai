import Link from 'next/link';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { formatCollectedAt } from '@/lib/collection-strip';
import { cn } from '@/lib/utils';
import { A2J_URL, ABOUT_GROUP, AUDIT_URL, METHODOLOGY_LINK, NAV_GROUPS, SOURCE_STATUS_HREF, type NavLink } from '@/lib/site-nav';

type FooterLink = NavLink & { external?: boolean; file?: boolean; inSidebar?: boolean };

const SIDEBAR_HREFS = new Set([
  ...NAV_GROUPS.flatMap((group) => group.links.map((link) => link.href)),
  SOURCE_STATUS_HREF,
  METHODOLOGY_LINK.href,
  A2J_URL,
]);

const extras: Record<string, FooterLink[]> = {
  Updates: [{ href: '/feed.xml', label: 'RSS', file: true }],
  About: [
    { href: '/api/policies', label: 'API', file: true },
    { href: 'https://github.com/l0cka/policai', label: 'GitHub', external: true },
    { href: 'https://github.com/l0cka/policai/issues', label: 'Feedback', external: true },
    { href: A2J_URL, label: 'Policai A2J' },
    { href: `${AUDIT_URL}/terms`, label: 'Terms' },
    { href: `${AUDIT_URL}/privacy`, label: 'Privacy policy' },
    { href: `${AUDIT_URL}/disclaimer`, label: 'Disclaimer' },
  ],
};

const groups = [...NAV_GROUPS, ABOUT_GROUP].map((group) => {
  const links: FooterLink[] = [...group.links, ...(extras[group.label] ?? [])].map((link) => ({
    ...link,
    inSidebar: SIDEBAR_HREFS.has(link.href),
  }));
  return { label: group.label, links, inSidebar: links.every((link) => link.inSidebar) };
});

const linkClass =
  'underline-grow transition-colors duration-[var(--dur-fast)] hover:text-foreground pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center';

export function Footer({ collectedAt }: { collectedAt: string | null }) {
  return (
    <footer className="border-t-2 border-[var(--rule-heavy)] bg-muted/35">
      <div className="container mx-auto grid gap-8 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12 lg:px-8 lg:pb-24">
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
          <p className="text-xs ">{formatCollectedAt(collectedAt)}</p>
          <ThemeToggle className="mt-2 self-start lg:hidden" />
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-6 text-xs sm:grid-cols-4 lg:grid-cols-2">
          {groups.map((group) => (
            <div
              key={group.label}
              className={cn('flex flex-col gap-2.5 pointer-coarse:gap-0', group.inSidebar && 'lg:hidden')}
            >
              <p className="page-eyebrow text-foreground/80">{group.label}</p>
              {group.links.map((link) =>
                link.file || link.href.startsWith('http') ? (
                  <a
                    key={link.href}
                    href={link.href}
                    {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    className={cn(linkClass, 'self-start text-muted-foreground', link.inSidebar && 'lg:hidden')}
                  >
                    {link.label}
                  </a>
                ) : (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(linkClass, 'self-start text-muted-foreground', link.inSidebar && 'lg:hidden')}
                  >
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
