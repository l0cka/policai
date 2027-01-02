'use client';

import { useState, useRef, useEffect, useId, useSyncExternalStore, type FocusEvent } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Landmark, LibraryBig, Menu, Newspaper, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PolicaiLogo } from '@/components/layout/PolicaiLogo';
import { SiteSwitcher } from '@/components/layout/SiteSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import {
  collectionStatusLabel,
  collectionTone,
  formatCollectedAt,
  isCollectionStale,
  type CollectionStrip,
} from '@/lib/collection-strip';
import { METHODOLOGY_LINK, NAV_GROUPS, SOURCE_STATUS_HREF, groupForPage, linkCurrent, type NavGroup } from '@/lib/site-nav';

type HeaderProps = CollectionStrip & { recordCount?: number };

const navItemClass = (current: boolean, sub = false) =>
  cn(
    'flex min-h-[34px] items-center justify-between gap-2 rounded-md px-2.5 text-compact transition-colors duration-[var(--dur-fast)] pointer-coarse:min-h-11',
    sub ? 'font-normal lg:pl-[22px]' : 'font-medium',
    current
      ? 'bg-foreground/[0.07] text-foreground'
      : 'text-foreground/75 hover:bg-foreground/[0.04] hover:text-foreground',
  );

function subscribeToReturn(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

function statusDescription(status: CollectionStrip, stale: boolean) {
  const { collectedAt, collectionHealth, successfulSourceCount, dueSourceCount } = status;
  const reach =
    collectionHealth === 'healthy'
      ? `All ${dueSourceCount} due sources reached`
      : `${successfulSourceCount}/${dueSourceCount} due sources reached`;
  const collected = formatCollectedAt(collectedAt);
  const label = collectionStatusLabel(status, stale);
  const spoken = stale ? [label, reach] : [label, reach, collected];
  return {
    label,
    tone: collectionTone(status, stale),
    title: `${collected}. ${reach}.`,
    ariaLabel: `Source status: ${spoken.join('. ').toLowerCase()}.`,
  };
}

const toneText = {
  calm: 'text-[var(--trust)]',
  quiet: 'text-muted-foreground',
  caution: 'text-[var(--caution)]',
} as const;

function SourceStatusBarLink({ status, stale }: { status: CollectionStrip; stale: boolean }) {
  const { label, tone, title, ariaLabel } = statusDescription(status, stale);
  return (
    <Link
      href={SOURCE_STATUS_HREF}
      title={title}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 text-xs font-medium transition-opacity hover:opacity-75 max-sm:min-w-11 max-sm:justify-end',
        toneText[tone],
      )}
    >
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-current" />
      <span className={tone === 'caution' ? undefined : 'max-sm:sr-only'}>{label}</span>
    </Link>
  );
}

function SourceStatusItem({
  status,
  stale,
  pathname,
  onNavigate,
}: {
  status: CollectionStrip;
  stale: boolean;
  pathname: string;
  onNavigate?: () => void;
}) {
  const { label, tone, title, ariaLabel } = statusDescription(status, stale);
  const current = linkCurrent(SOURCE_STATUS_HREF, pathname);
  return (
    <Link
      href={SOURCE_STATUS_HREF}
      onClick={onNavigate}
      title={title}
      aria-label={ariaLabel}
      aria-current={current}
      className={cn(navItemClass(Boolean(current)), 'justify-start py-1.5')}
    >
      <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full bg-current', toneText[tone])} />
      <span className="flex flex-col">
        Source status
        {tone === 'caution' ? (
          <span className={cn('text-xs font-normal leading-4', toneText.caution)}>{label}</span>
        ) : null}
      </span>
    </Link>
  );
}

const BAR_ICONS: Record<string, LucideIcon> = {
  Register: Landmark,
  Updates: Newspaper,
  Collections: LibraryBig,
};

const barItemClass = (current: boolean) =>
  cn(
    'flex h-14 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors duration-[var(--dur-fast)]',
    current ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
  );

function PhoneBarLinks({ pathname, onNavigate }: { pathname: string; onNavigate: () => void }) {
  const currentGroup = groupForPage(pathname);
  return NAV_GROUPS.map((group) => {
    const Icon = BAR_ICONS[group.label];
    const { href } = group.links[0];
    const current = group === currentGroup;
    return (
      <Link
        key={group.label}
        href={href}
        onClick={onNavigate}
        aria-current={current ? (pathname === href ? 'page' : 'true') : undefined}
        className={barItemClass(current)}
      >
        <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={current ? 2.25 : 1.75} />
        {group.label}
      </Link>
    );
  });
}

function NavGroups({
  groups,
  pathname,
  recordCount,
  idPrefix,
  onNavigate,
}: {
  groups: readonly NavGroup[];
  pathname: string;
  recordCount?: number;
  idPrefix: string;
  onNavigate?: () => void;
}) {
  return groups.map((group, index) => {
    const labelId = `${idPrefix}-${index}`;
    return (
      <div key={group.label} role="group" aria-labelledby={labelId} className={cn('grid grid-cols-2 gap-px lg:grid-cols-1', index > 0 && 'mt-1.5')}>
        <p id={labelId} className="col-span-full flex h-[26px] items-center px-2.5 text-xs text-muted-foreground">
          {group.label}
        </p>
        {group.links.map((link) => {
          const current = linkCurrent(link.href, pathname);
          return (
            <Link
              key={link.href}
              href={link.href}
              onClick={onNavigate}
              aria-current={current}
              className={navItemClass(Boolean(current), true)}
            >
              {link.label}
              {link.href === '/' && recordCount !== undefined ? (
                <span className="text-xs tabular-nums text-muted-foreground">{recordCount}</span>
              ) : null}
            </Link>
          );
        })}
      </div>
    );
  });
}

export function Header({ recordCount, ...status }: HeaderProps) {
  const { collectedAt, renderedAt } = status;
  const pathname = usePathname();
  const groupId = useId();
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileButtonRef = useRef<HTMLButtonElement>(null);
  const stale = useSyncExternalStore(
    subscribeToReturn,
    () => isCollectionStale(collectedAt, Date.now()),
    () => isCollectionStale(collectedAt, Date.parse(renderedAt)),
  );

  useEffect(() => {
    if (!mobileOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMobileOpen(false);
      mobileButtonRef.current?.focus();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [mobileOpen]);

  const closeMobile = () => setMobileOpen(false);

  const closeOnFocusLeave = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || event.currentTarget.contains(next)) return;
    if (mobileButtonRef.current?.contains(next)) return;
    closeMobile();
  };

  const methodologyCurrent = linkCurrent(METHODOLOGY_LINK.href, pathname);
  const aboutLinks = (onNavigate?: () => void) => (
    <>
      <SourceStatusItem status={status} stale={stale} pathname={pathname} onNavigate={onNavigate} />
      <Link
        href={METHODOLOGY_LINK.href}
        onClick={onNavigate}
        aria-current={methodologyCurrent}
        className={navItemClass(Boolean(methodologyCurrent))}
      >
        {METHODOLOGY_LINK.label}
      </Link>
    </>
  );

  return (
    <>
      <aside aria-label="Site" data-print-hidden className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col gap-3.5 overflow-y-auto bg-chrome p-3 lg:flex">
        <Link href="/" aria-label="Policai home" className="flex min-h-9 items-center px-2.5">
          <PolicaiLogo iconClassName="h-5 w-5" textClassName="text-[1.0625rem] font-semibold tracking-[-0.02em]" />
        </Link>
        <SiteSwitcher />
        <nav aria-label="Primary" className="flex flex-col">
          <NavGroups groups={NAV_GROUPS} pathname={pathname} recordCount={recordCount} idPrefix={`${groupId}-side`} />
        </nav>
        <div className="mt-auto flex flex-col gap-px">
          <nav aria-label="About Policai" className="flex flex-col gap-px">
            {aboutLinks()}
          </nav>
          <div className="mt-2 border-t border-border px-2.5 pt-2">
            <ThemeToggle label="Colour theme, header" size="compact" className="self-start" />
          </div>
        </div>
      </aside>

      <header
        data-site-header
        className="sticky top-0 z-50 w-full border-b border-border bg-chrome/95 text-foreground backdrop-blur-sm lg:hidden"
      >
        <div className="flex h-12 items-center gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="Policai home" className="shrink-0">
            <PolicaiLogo iconClassName="h-5 w-5" textClassName="text-[1.0625rem] font-semibold tracking-[-0.02em]" />
          </Link>
          <div className="ml-auto">
            <SourceStatusBarLink status={status} stale={stale} />
          </div>
        </div>
      </header>

      {mobileOpen ? (
        <div aria-hidden="true" onClick={closeMobile} className="fixed inset-0 z-50 bg-black/40 lg:hidden" />
      ) : null}
      <div
        data-print-hidden
        className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-chrome pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden"
      >
        <nav aria-label="Sections" className="mx-auto grid max-w-xl grid-cols-4">
          <PhoneBarLinks pathname={pathname} onNavigate={closeMobile} />
          <button
            type="button"
            className={barItemClass(mobileOpen)}
            aria-expanded={mobileOpen}
            ref={mobileButtonRef}
            aria-controls={mobileOpen ? 'mobile-navigation' : undefined}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <X aria-hidden="true" className="h-5 w-5" /> : <Menu aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />}
            {mobileOpen ? 'Close' : 'Menu'}
          </button>
        </nav>
        {mobileOpen && (
          <div
            id="mobile-navigation"
            onBlur={closeOnFocusLeave}
            className="sheet-in absolute inset-x-0 bottom-full max-h-[calc(100dvh-var(--phone-bar)-1rem)] overflow-y-auto overscroll-contain rounded-t-xl border-t border-border bg-popover p-3 shadow-[var(--shadow-lift)]"
          >
            <SiteSwitcher className="mb-1" showDescription={false} />
            <nav aria-label="Mobile" className="flex flex-col gap-px">
              <NavGroups
                groups={NAV_GROUPS}
                pathname={pathname}
                recordCount={recordCount}
                idPrefix={`${groupId}-menu`}
                onNavigate={closeMobile}
              />
              <div className="my-1.5 border-t border-border" />
              <div className="grid grid-cols-2 gap-px">{aboutLinks(closeMobile)}</div>
              <div className="my-1.5 border-t border-border" />
              <div className="flex items-center justify-between gap-3 px-2.5">
                <span className="text-xs text-muted-foreground">{formatCollectedAt(collectedAt)}</span>
                <ThemeToggle label="Colour theme, menu" className="shrink-0" />
              </div>
            </nav>
          </div>
        )}
      </div>
    </>
  );
}
