'use client';

import { useEffect, useRef, useState, type FocusEvent } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { IconLock, IconMenu, IconX } from '@/components/icons';
import { BETA_PREVIEW_NAV, isPathActive, MARKETING_NAV, type NavItem } from '@/components/layout/nav';
import { PolicaiAuditLogo } from '@/components/layout/PolicaiAuditLogo';
import { SiteSwitcher } from '@/components/layout/SiteSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import '@/components/beta/beta.css';

function SiteNavLinks({
  items,
  pathname,
  onNavigate,
}: {
  items: readonly NavItem[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={isPathActive(pathname, item.matchPrefixes) ? 'page' : undefined}
          className="nav-item"
          onClick={onNavigate}
        >
          {item.label}
        </Link>
      ))}
    </>
  );
}

export function AuditHeader({
  isSignedIn = false,
  betaMode = false,
  betaLocked = false,
}: {
  isSignedIn?: boolean;
  betaMode?: boolean;
  betaLocked?: boolean;
}) {
  const pathname = usePathname() ?? '/';
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMobileOpen(false);
      mobileButtonRef.current?.focus();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  const closeMobile = () => setMobileOpen(false);

  const handleFocusLeave = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || event.currentTarget.contains(next)) return;
    if (mobileButtonRef.current?.contains(next)) return;
    closeMobile();
  };

  const navItems = betaLocked ? BETA_PREVIEW_NAV : MARKETING_NAV;
  const accountHref = betaLocked ? '/#beta-access' : isSignedIn ? '/workspaces' : '/login';
  const accountLabel = betaLocked ? 'Beta access' : isSignedIn ? 'Your workspaces' : 'Sign in';
  const accountActive = betaLocked
    ? false
    : isSignedIn
      ? isPathActive(pathname, ['/workspaces'])
      : pathname === '/login';

  return (
    <>
      <aside className="app-sidebar" aria-label="Site" data-print-hidden>
        <Link href="/" aria-label="Policai Audit home" className="app-brand">
          <PolicaiAuditLogo />
        </Link>

        <SiteSwitcher />

        <nav aria-label="Primary" className="app-nav">
          <SiteNavLinks items={navItems} pathname={pathname} />
        </nav>

        <div className="app-sidebar-foot">
          <Link
            href={accountHref}
            aria-current={accountActive ? 'page' : undefined}
            className="nav-item"
          >
            <span>{accountLabel}</span>
            {betaLocked ? <IconLock size={14} /> : null}
          </Link>
          {betaMode && !betaLocked ? (
            <div className="beta-sidebar-status">
              <span className="beta-sidebar-badge">
                <span className="beta-pill-dot" aria-hidden="true" />
                Private beta
              </span>
              <form action="/api/beta/lock" method="POST">
                <button type="submit" className="beta-lock-button">
                  <IconLock size={12} />
                  <span>Lock preview</span>
                </button>
              </form>
            </div>
          ) : null}
          <div className="app-sidebar-theme">
            <ThemeToggle label="Colour theme, sidebar" size="compact" />
          </div>
        </div>
      </aside>

      <header className="app-topbar" data-site-header data-print-hidden>
        <Link href="/" aria-label="Policai Audit home" className="app-brand" onClick={closeMobile}>
          <PolicaiAuditLogo />
        </Link>

        <button
          type="button"
          ref={mobileButtonRef}
          className="menu-toggle"
          aria-expanded={mobileOpen}
          aria-controls={mobileOpen ? 'audit-mobile-navigation' : undefined}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMobileOpen((open) => !open)}
        >
          {mobileOpen ? <IconX size={20} /> : <IconMenu size={20} />}
        </button>

        {mobileOpen ? (
          <div id="audit-mobile-navigation" className="menu-panel" onBlur={handleFocusLeave}>
            <SiteSwitcher />
            <nav aria-label="Mobile" className="menu-links">
              <SiteNavLinks items={navItems} pathname={pathname} onNavigate={closeMobile} />
              <hr className="menu-sep" />
              <Link
                href={accountHref}
                aria-current={accountActive ? 'page' : undefined}
                className="nav-item"
                onClick={closeMobile}
              >
                <span>{accountLabel}</span>
                {betaLocked ? <IconLock size={14} /> : null}
              </Link>
              {betaMode && !betaLocked ? (
                <form action="/api/beta/lock" method="POST">
                  <button type="submit" className="nav-item" onClick={closeMobile}>
                    <span>Lock beta preview</span>
                    <IconLock size={14} />
                  </button>
                </form>
              ) : null}
              <hr className="menu-sep" />
              <div className="menu-footer">
                <span className="menu-footer-label">Colour theme</span>
                <ThemeToggle label="Colour theme, menu" />
              </div>
            </nav>
          </div>
        ) : null}
      </header>
    </>
  );
}
