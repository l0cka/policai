'use client';

import { useEffect, useRef, useState, type FocusEvent } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { IconMenu, IconX } from '@/components/icons';
import { isPathActive, MARKETING_NAV } from '@/components/layout/nav';
import { PolicaiAuditLogo } from '@/components/layout/PolicaiAuditLogo';
import { SiteSwitcher } from '@/components/layout/SiteSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';

function SiteNavLinks({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      {MARKETING_NAV.map((item) => (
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

export function AuditHeader() {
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

  const loginActive = pathname === '/login';

  return (
    <>
      <aside className="app-sidebar" aria-label="Site" data-print-hidden>
        <Link href="/" aria-label="Policai Audit home" className="app-brand">
          <PolicaiAuditLogo />
        </Link>

        <SiteSwitcher />

        <nav aria-label="Primary" className="app-nav">
          <SiteNavLinks pathname={pathname} />
        </nav>

        <div className="app-sidebar-foot">
          <Link
            href="/login"
            aria-current={loginActive ? 'page' : undefined}
            className="nav-item"
          >
            Sign in
          </Link>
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
              <SiteNavLinks pathname={pathname} onNavigate={closeMobile} />
              <hr className="menu-sep" />
              <Link
                href="/login"
                aria-current={loginActive ? 'page' : undefined}
                className="nav-item"
                onClick={closeMobile}
              >
                <span>Sign in</span>
              </Link>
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
