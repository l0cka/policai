'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { groupForPage, linkCurrent } from '@/lib/site-nav';

export function SectionNav() {
  const pathname = usePathname();
  const group = groupForPage(pathname);
  if (!group) return null;
  const hasExactMatch = group.links.some((view) => view.href === pathname);

  return (
    <nav aria-label={`${group.label} views`} className="border-b border-[var(--rule-hair)] bg-chrome lg:hidden">
      <div className="container mx-auto flex flex-nowrap items-stretch gap-x-4 overflow-x-auto no-scrollbar px-4 sm:gap-x-6 sm:px-6 lg:px-8">
        {group.links.map((view) => {
          const current = hasExactMatch
            ? view.href === pathname
              ? 'page'
              : undefined
            : linkCurrent(view.href, pathname);
          const active = Boolean(current);
          return (
            <Link
              key={view.href}
              href={view.href}
              prefetch={current === 'page' ? false : undefined}
              aria-current={current}
              className={cn(
                'relative flex min-h-11 shrink-0 items-center whitespace-nowrap text-[13px] transition-colors duration-[var(--dur-fast)] sm:text-sm',
                active
                  ? 'font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-primary'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {view.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
