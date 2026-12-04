export interface NavItem {
  href: string;
  label: string;
  matchPrefixes: readonly string[];
  excludePrefixes?: readonly string[];
}

export const MARKETING_NAV: readonly NavItem[] = [
  { href: '/', label: 'Overview', matchPrefixes: ['/'] },
  { href: '/demo', label: 'Sample workspace', matchPrefixes: ['/demo'] },
  { href: '/pack', label: 'Audit packs', matchPrefixes: ['/pack', '/packs'] },
  { href: '/pricing', label: 'Pricing', matchPrefixes: ['/pricing'] },
  { href: '/workspaces', label: 'Your workspaces', matchPrefixes: ['/workspaces'] },
];

export const BETA_PREVIEW_NAV: readonly NavItem[] = [
  { href: '/', label: 'Coming soon', matchPrefixes: ['/'] },
  { href: '/demo', label: 'Sample workspace', matchPrefixes: ['/demo'] },
  { href: '/pack/sample', label: 'Sample board brief', matchPrefixes: ['/pack/sample'] },
];

export const WORKSPACE_NAV: readonly NavItem[] = [
  {
    href: '/workspaces',
    label: 'Assessments',
    matchPrefixes: ['/workspaces'],
    excludePrefixes: ['/workspaces/api-keys'],
  },
  {
    href: '/workspaces/api-keys',
    label: 'API & MCP',
    matchPrefixes: ['/workspaces/api-keys'],
  },
  { href: '/demo', label: 'Sample workspace', matchPrefixes: ['/demo'] },
  { href: '/pack', label: 'Audit packs', matchPrefixes: ['/pack', '/packs'] },
];

function matchesAnyPrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function isPathActive(
  pathname: string,
  prefixes: readonly string[],
  excludePrefixes?: readonly string[],
): boolean {
  if (excludePrefixes && matchesAnyPrefix(pathname, excludePrefixes)) {
    return false;
  }
  return matchesAnyPrefix(pathname, prefixes);
}
