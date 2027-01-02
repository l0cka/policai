'use client';

import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import CompanionMark from './companion-mark';
import { Calendar, Clock, Menu, Network, Radar, X } from './icons';
import ThemeToggle from './theme-toggle';

const GROUPS: Array<{ label: string; links: Array<[href: string, label: string]> }> = [
  { label: 'Radar', links: [['/', 'Feed'], ['/this-week', 'This week'], ['/deadlines', 'Deadlines']] },
  { label: 'Reference', links: [['/sector', 'Sector'], ['/health', 'Source health']] },
];

const BAR_LINKS = [
  { href: '/', label: 'Feed', Icon: Radar },
  { href: '/this-week', label: 'This week', Icon: Calendar },
  { href: '/deadlines', label: 'Deadlines', Icon: Clock },
  { href: '/sector', label: 'Sector', Icon: Network },
];

const isCurrent = (href: string, path: string) => (href === '/' ? path === '/' : path.startsWith(href));

const SITES: Array<[href: string, label: string, current?: 'current']> = [
  ['https://policai.org', 'Register'],
  ['https://a2j.policai.org', 'A2J', 'current'],
  ['https://audit.policai.org', 'Audit'],
];

const SITE_DESCRIPTORS: Record<string, string> = {
  Register: 'Public AI rules register',
  A2J: 'Access to justice radar',
  Audit: 'Private audit packs & workspaces',
};

function SiteSwitcher() {
  return (
    <div className="site-switcher-wrap">
      <nav className="site-switcher" aria-label="Policai sites">
        {SITES.map(([href, label, current]) => (
          <a
            key={href}
            href={href}
            title={SITE_DESCRIPTORS[label]}
            aria-current={current ? 'true' : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      <p className="site-switcher-caption">{SITE_DESCRIPTORS.A2J}</p>
    </div>
  );
}

function NavLinks({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  return GROUPS.map((group) => (
    <div className="nav-group" key={group.label}>
      <p className="nav-group-label">{group.label}</p>
      {group.links.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={isCurrent(href, path) ? 'page' : undefined}
          className="nav-link"
          onClick={onNavigate}
        >
          {label}
        </Link>
      ))}
    </div>
  ));
}

function Brand() {
  return (
    <Link href="/" aria-label="Policai A2J home" className="brand">
      <CompanionMark />
      <span className="brand-wordmark">policai</span>
      <span className="brand-edition">A2J</span>
    </Link>
  );
}

export default function Nav({ status }: { status: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && open) {
        menuButton.current?.focus();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  const closeMenu = () => setOpen(false);

  const closeOnFocusLeave = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || event.currentTarget.contains(next)) return;
    if (menuButton.current?.contains(next)) return;
    closeMenu();
  };

  return (
    <>
      <aside className="sidebar" aria-label="Site">
        <Brand />
        <SiteSwitcher />
        <nav className="side-nav" aria-label="Primary">
          <NavLinks path={path} />
        </nav>
        <div className="sidebar-foot">
          <div className="sidebar-status">
            {status}
            <ThemeToggle label="Colour theme, header" />
          </div>
        </div>
      </aside>

      <header className="topbar">
        <Brand />
        <div className="topbar-end">{status}</div>
      </header>

      {open ? <div className="phone-bar-scrim" aria-hidden="true" onClick={closeMenu} /> : null}
      <div className="phone-bar" data-print-hidden>
        <nav className="phone-bar-links" aria-label="Sections">
          {BAR_LINKS.map(({ href, label, Icon }) => (
            <Link key={href} href={href} aria-current={isCurrent(href, path) ? 'page' : undefined} onClick={closeMenu}>
              <Icon />
              {label}
            </Link>
          ))}
          <button
            type="button"
            ref={menuButton}
            aria-expanded={open}
            aria-controls="mobile-navigation"
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((current) => !current)}
          >
            {open ? <X /> : <Menu />}
            {open ? 'Close' : 'Menu'}
          </button>
        </nav>
        <div id="mobile-navigation" className="mobile-nav-panel" hidden={!open} onBlur={closeOnFocusLeave}>
          <SiteSwitcher />
          <nav className="side-nav" aria-label="Mobile">
            <NavLinks path={path} onNavigate={closeMenu} />
          </nav>
          <div className="mobile-nav-theme">
            <span>Theme</span>
            <ThemeToggle label="Colour theme, menu" />
          </div>
        </div>
      </div>
    </>
  );
}
