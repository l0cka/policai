'use client';

import { useEffect, useRef, useState, type FocusEvent } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { IconArrowUpRight, IconMenu, IconX } from '@/components/icons';
import { isPathActive, WORKSPACE_NAV } from '@/components/layout/nav';
import { PolicaiAuditLogo } from '@/components/layout/PolicaiAuditLogo';
import { PUBLIC_REGISTER_URL } from '@/components/layout/site-copy';
import { ThemeToggle } from '@/components/layout/ThemeToggle';

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <>
      {WORKSPACE_NAV.map((item) => (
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

function RegisterLink({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <>
      <a
        href={PUBLIC_REGISTER_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="nav-item"
        onClick={onNavigate}
      >
        <span>Policai register</span>
        <IconArrowUpRight size={14} />
      </a>
      <a
        href={`${PUBLIC_REGISTER_URL}/search`}
        target="_blank"
        rel="noopener noreferrer"
        className="nav-item"
        onClick={onNavigate}
      >
        <span>Clause search</span>
        <IconArrowUpRight size={14} />
      </a>
    </>
  );
}

function SignOutForm() {
  return (
    <form action="/api/auth/logout" method="POST">
      <button type="submit" className="nav-item nav-item--button">
        Sign out
      </button>
    </form>
  );
}

export function WorkspaceNav() {
  const pathname = usePathname() ?? '/workspaces';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);

  const handleFocusLeave = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || event.currentTarget.contains(next)) return;
    if (menuButtonRef.current?.contains(next)) return;
    closeMenu();
  };

  return (
    <>
      <aside className="app-sidebar" aria-label="Workspace" data-print-hidden>
        <Link href="/" aria-label="Policai Audit home" className="app-brand">
          <PolicaiAuditLogo />
        </Link>
        <nav aria-label="Primary" className="app-nav">
          <NavLinks pathname={pathname} />
        </nav>
        <div className="app-sidebar-foot">
          <RegisterLink />
          <SignOutForm />
          <div className="app-sidebar-theme">
            <ThemeToggle label="Colour theme, sidebar" size="compact" />
          </div>
        </div>
      </aside>

      <header className="app-topbar" data-site-header data-print-hidden>
        <Link href="/" aria-label="Policai Audit home" className="app-brand" onClick={closeMenu}>
          <PolicaiAuditLogo />
        </Link>
        <button
          type="button"
          ref={menuButtonRef}
          className="menu-toggle"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? 'workspace-mobile-navigation' : undefined}
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <IconX size={20} /> : <IconMenu size={20} />}
        </button>

        {menuOpen ? (
          <div id="workspace-mobile-navigation" className="menu-panel" onBlur={handleFocusLeave}>
            <nav aria-label="Mobile" className="menu-links">
              <NavLinks pathname={pathname} onNavigate={closeMenu} />
              <hr className="menu-sep" />
              <RegisterLink onNavigate={closeMenu} />
              <SignOutForm />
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
