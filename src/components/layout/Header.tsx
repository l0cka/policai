'use client';

import { Fragment, useState, useRef, useEffect, useSyncExternalStore, type FocusEvent } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PolicaiLogo } from '@/components/layout/PolicaiLogo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import {
  collectionStatusLabel,
  collectionTone,
  formatCollectedAt,
  isCollectionStale,
  type CollectionStrip,
} from '@/lib/collection-strip';
import { A2J_URL, ABOUT_SECTION, AUDIT_CTA_ENABLED, AUDIT_URL, PRIMARY_SECTIONS, isSectionActive, type NavSection } from '@/lib/site-nav';

const navItemClass = (active: boolean, sub = false) =>
  cn(
    'flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-[13px] transition-colors duration-[var(--dur-fast)] pointer-coarse:min-h-11',
    sub ? 'pl-6 font-normal' : 'font-medium',
    active
      ? 'bg-foreground/[0.07] text-foreground'
      : 'text-foreground/70 hover:bg-foreground/[0.04] hover:text-foreground',
  );

function subscribeToReturn(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

function SourceStatusLink({
  status,
  stale,
  onNavigate,
  labelled = false,
  className,
}: {
  status: CollectionStrip;
  stale: boolean;
  onNavigate?: () => void;
  labelled?: boolean;
  className?: string;
}) {
  const { collectedAt, collectionHealth, successfulSourceCount, dueSourceCount } = status;
  const healthy = collectionHealth === 'healthy';
  const tone = collectionTone(status, stale);
  const reach = healthy
    ? `All ${dueSourceCount} due sources reached`
    : `${successfulSourceCount}/${dueSourceCount} due sources reached`;
  const collected = formatCollectedAt(collectedAt);
  const label = collectionStatusLabel(status, stale);
  const spoken = stale ? [label, reach] : [label, reach, collected];
  return (
    <Link
      href="/status"
      onClick={onNavigate}
      title={`${collected}. ${reach}.`}
      aria-label={`Source status: ${spoken.join('. ').toLowerCase()}.`}
      className={cn(
        'inline-flex items-center gap-2 text-xs font-medium transition-opacity hover:opacity-75',
        tone === 'calm' && 'text-[var(--trust)]',
        tone === 'quiet' && 'text-muted-foreground',
        tone === 'caution' && 'text-[var(--caution)]',
        className,
      )}
    >
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-current" />
      <span
        className={cn(
          !labelled && (tone === 'caution' ? 'max-sm:max-w-[7.5rem] max-sm:leading-tight' : 'max-sm:sr-only'),
        )}
      >
        {label}
      </span>
    </Link>
  );
}

export function Header(status: CollectionStrip) {
  const { collectedAt, renderedAt } = status;
  const pathname = usePathname();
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

  const aboutActive = isSectionActive(ABOUT_SECTION, pathname);
  const closeMobile = () => setMobileOpen(false);

  const closeOnFocusLeave = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || event.currentTarget.contains(next)) return;
    if (mobileButtonRef.current?.contains(next)) return;
    closeMobile();
  };

  const sectionLinks = (section: NavSection, onNavigate?: () => void) => {
    const views = section.views.filter((view) => view.href !== section.href);
    const onView = views.some((view) => view.href === pathname);
    const current = isSectionActive(section, pathname) && !onView;
    return (
      <Fragment key={section.href}>
        <Link
          href={section.href}
          onClick={onNavigate}
          aria-current={current ? 'page' : undefined}
          className={navItemClass(current)}
        >
          {section.label}
        </Link>
        {views.length > 0 && (
          <div className="flex flex-col gap-px">
            {views.map((view) => (
              <Link
                key={view.href}
                href={view.href}
                onClick={onNavigate}
                aria-current={view.href === pathname ? 'page' : undefined}
                className={navItemClass(view.href === pathname, true)}
              >
                {view.label}
              </Link>
            ))}
          </div>
        )}
      </Fragment>
    );
  };

  const a2jLink = (onNavigate?: () => void) => (
    <a href={A2J_URL} onClick={onNavigate} className={navItemClass(false)}>
      A2J
      <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 opacity-55" />
    </a>
  );

  const auditLink = (onNavigate?: () => void) =>
    AUDIT_CTA_ENABLED ? (
      <a href={AUDIT_URL} onClick={onNavigate} className={navItemClass(false)}>
        Audit
        <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 opacity-55" />
      </a>
    ) : null;

  return (
    <>
      <aside aria-label="Site" data-print-hidden className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col gap-4 overflow-y-auto bg-chrome p-3 lg:flex">
        <Link href="/" aria-label="Policai home" className="flex min-h-9 items-center px-2.5">
          <PolicaiLogo iconClassName="h-5 w-5" textClassName="text-[1.0625rem] font-semibold tracking-[-0.02em]" />
        </Link>
        <nav aria-label="Primary" className="flex flex-col gap-px">
          {PRIMARY_SECTIONS.map((section) => sectionLinks(section))}
        </nav>
        <div className="mt-auto flex flex-col gap-px">
          <Link
            href={ABOUT_SECTION.href}
            aria-current={aboutActive ? 'page' : undefined}
            className={navItemClass(aboutActive)}
          >
            {ABOUT_SECTION.label}
          </Link>
          {a2jLink()}
          {auditLink()}
          <div className="mt-2 flex flex-col gap-2 border-t border-border px-2.5 pt-2">
            <SourceStatusLink status={status} stale={stale} labelled className="min-h-9 pointer-coarse:min-h-11" />
            <ThemeToggle label="Colour theme, header" size="compact" className="self-start" />
          </div>
        </div>
      </aside>

      <header
        data-site-header
        className="sticky top-0 z-50 w-full border-b border-border bg-chrome/95 text-foreground backdrop-blur-sm lg:hidden"
      >
        <div className="flex h-14 items-center gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="Policai home" className="shrink-0">
            <PolicaiLogo iconClassName="h-5 w-5" textClassName="text-[1.0625rem] font-semibold tracking-[-0.02em]" />
          </Link>
          <div className="ml-auto flex h-full items-center gap-2">
            <SourceStatusLink
              status={status}
              stale={stale}
              className="min-h-11 max-sm:min-w-11 max-sm:justify-center"
            />
            <button
              type="button"
              className="-mr-2 flex h-11 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-foreground/[0.06]"
              aria-expanded={mobileOpen}
              ref={mobileButtonRef}
              aria-controls={mobileOpen ? 'mobile-navigation' : undefined}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileOpen((open) => !open)}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div
            id="mobile-navigation"
            onBlur={closeOnFocusLeave}
            className="dropdown-in absolute inset-x-0 top-full z-50 max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-b border-border bg-popover shadow-[var(--shadow-lift)]"
          >
            <nav aria-label="Mobile" className="flex flex-col gap-px p-2">
              {PRIMARY_SECTIONS.map((section) => sectionLinks(section, closeMobile))}
              <div className="my-2 border-t border-border" />
              {sectionLinks(ABOUT_SECTION, closeMobile)}
              {a2jLink(closeMobile)}
              {auditLink(closeMobile)}
              <div className="my-2 border-t border-border" />
              <div className="flex flex-col gap-1 px-2.5 pb-2">
                <SourceStatusLink status={status} stale={stale} onNavigate={closeMobile} labelled className="min-h-11" />
                <span className="text-xs text-muted-foreground">{formatCollectedAt(collectedAt)}</span>
                <ThemeToggle label="Colour theme, menu" className="mt-2 self-start" />
              </div>
            </nav>
          </div>
        )}
      </header>
    </>
  );
}
