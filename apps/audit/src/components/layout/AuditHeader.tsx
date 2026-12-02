'use client';

import { useEffect, useRef, useState, type FocusEvent } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { IconArrowUpRight, IconMenu, IconX } from '@/components/icons';
import { PolicaiAuditLogo } from '@/components/layout/PolicaiAuditLogo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';

const PRIMARY_NAV = [
  { href: '/pack', label: 'Audit Packs', matchPrefixes: ['/pack', '/packs'] },
  { href: '/demo', label: 'Live Demo', matchPrefixes: ['/demo'] },
  { href: '/workspaces', label: 'Workspaces', matchPrefixes: ['/workspaces'] },
] as const;

function isPathActive(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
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
    <header className="site-header" data-site-header>
      <div className="container masthead">
        <Link href="/" aria-label="Policai Audit home" className="brand-link" onClick={closeMobile}>
          <PolicaiAuditLogo />
        </Link>

        <nav aria-label="Primary" className="site-nav">
          {PRIMARY_NAV.map((item) => {
            const active = isPathActive(pathname, item.matchPrefixes);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className="site-nav-link"
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="header-rail">
          <div className="header-desktop-actions">
            <a
              href="https://policai.org"
              target="_blank"
              rel="noopener noreferrer"
              className="header-external-link"
            >
              <span>Public Register</span>
              <IconArrowUpRight size={14} />
            </a>
            <span aria-hidden="true" className="header-rail-sep" />
            <Link
              href="/login"
              aria-current={loginActive ? 'page' : undefined}
              className="site-nav-link"
            >
              Sign in
            </Link>
            <ThemeToggle label="Colour theme, header" size="compact" />
          </div>

          <button
            type="button"
            ref={mobileButtonRef}
            className="mobile-menu-toggle"
            aria-expanded={mobileOpen}
            aria-controls={mobileOpen ? 'audit-mobile-navigation' : undefined}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <IconX size={20} /> : <IconMenu size={20} />}
          </button>
        </div>
      </div>

      {mobileOpen ? (
        <div
          id="audit-mobile-navigation"
          className="mobile-nav-panel"
          onBlur={handleFocusLeave}
        >
          <nav aria-label="Mobile" className="mobile-nav-links">
            {PRIMARY_NAV.map((item) => {
              const active = isPathActive(pathname, item.matchPrefixes);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className="mobile-nav-link"
                  onClick={closeMobile}
                >
                  <span>{item.label}</span>
                </Link>
              );
            })}
            <hr className="mobile-nav-sep" />
            <Link
              href="/login"
              aria-current={loginActive ? 'page' : undefined}
              className="mobile-nav-link"
              onClick={closeMobile}
            >
              <span>Sign in</span>
            </Link>
            <a
              href="https://policai.org"
              target="_blank"
              rel="noopener noreferrer"
              className="mobile-nav-link"
              onClick={closeMobile}
            >
              <span>Public Register</span>
              <IconArrowUpRight size={15} />
            </a>
            <hr className="mobile-nav-sep" />
            <div className="mobile-nav-footer">
              <span className="label">Colour theme</span>
              <ThemeToggle label="Colour theme, menu" />
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
