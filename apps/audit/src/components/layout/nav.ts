export interface NavItem {
  href: string;
  label: string;
  matchPrefixes: readonly string[];
}

export const MARKETING_NAV: readonly NavItem[] = [
  { href: '/', label: 'Overview', matchPrefixes: ['/'] },
  { href: '/demo', label: 'Sample workspace', matchPrefixes: ['/demo'] },
  { href: '/pack', label: 'Audit packs', matchPrefixes: ['/pack', '/packs'] },
  { href: '/pricing', label: 'Pricing', matchPrefixes: ['/pricing'] },
  { href: '/workspaces', label: 'Your workspaces', matchPrefixes: ['/workspaces'] },
];

export const WORKSPACE_NAV: readonly NavItem[] = [
  { href: '/workspaces', label: 'Assessments', matchPrefixes: ['/workspaces'] },
  { href: '/demo', label: 'Sample workspace', matchPrefixes: ['/demo'] },
  { href: '/pack', label: 'Audit packs', matchPrefixes: ['/pack', '/packs'] },
];

export function isPathActive(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
