'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { groupForPage, linkCurrent } from '@/lib/site-nav';

export function SectionNav() {
  const pathname = usePathname();
  const group = groupForPage(pathname);
  const stripRef = useRef<HTMLDivElement>(null);

  // A tab past the right edge would leave the reader with no sign of where
  // they are, so bring the current one into the strip. Only the strip moves.
  useEffect(() => {
    const strip = stripRef.current;
    const current = strip?.querySelector<HTMLElement>('[aria-current]');
    if (!strip || !current) return;
    strip.scrollLeft = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);

  if (!group) return null;
  const hasExactMatch = group.links.some((view) => view.href === pathname);

  return (
    <nav aria-label={`${group.label} views`} className="border-b border-[var(--rule-hair)] bg-chrome lg:hidden">
      <div ref={stripRef} className="container relative mx-auto flex flex-nowrap items-stretch gap-x-4 overflow-x-auto no-scrollbar px-4 [mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-2rem),transparent)] sm:gap-x-6 sm:px-6 lg:px-8">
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
                'relative flex min-h-11 shrink-0 items-center whitespace-nowrap text-sm transition-colors duration-[var(--dur-fast)] sm:text-sm',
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
