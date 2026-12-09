export type NavLink = { href: string; label: string };

export type NavGroup = {
  label: string;
  links: readonly NavLink[];
};

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: 'Register',
    links: [
      { href: '/', label: 'Records' },
      { href: '/timeline', label: 'Timeline' },
      { href: '/coverage', label: 'Coverage map' },
      { href: '/rule-finder', label: 'Rule finder' },
      { href: '/search', label: 'Clause search' },
      { href: '/following', label: 'Following' },
    ],
  },
  {
    label: 'Updates',
    links: [
      { href: '/this-week', label: 'This week' },
      { href: '/developments', label: 'Developments' },
    ],
  },
  {
    label: 'Collections',
    links: [
      { href: '/guides', label: 'Guides' },
      { href: '/legislation', label: 'Legislation' },
      { href: '/courts', label: 'Courts' },
      { href: '/analysis', label: 'Analysis' },
    ],
  },
];

export const SOURCE_STATUS_HREF = '/status';
export const METHODOLOGY_LINK: NavLink = { href: '/methodology', label: 'Methodology' };

export const ABOUT_GROUP: NavGroup = {
  label: 'About',
  links: [
    METHODOLOGY_LINK,
    { href: SOURCE_STATUS_HREF, label: 'Source status' },
    { href: '/status/refusals', label: 'Refusing sites' },
    { href: '/status/reuse', label: 'Reuse terms' },
  ],
};

const RECORD_ROUTES = ['/policies'];

export const A2J_URL = 'https://a2j.policai.org';
export const AUDIT_URL = 'https://audit.policai.org';
export const AUDIT_CTA_ENABLED = process.env.NEXT_PUBLIC_POLICAI_AUDIT_LIVE !== 'false';

type SiteLink = NavLink & { current: boolean; description: string };

export const POLICAI_SITES: readonly SiteLink[] = [
  { href: 'https://policai.org', label: 'Register', current: true, description: 'Public AI rules register' },
  { href: A2J_URL, label: 'A2J', current: false, description: 'Access to justice radar' },
  ...(AUDIT_CTA_ENABLED
    ? [{ href: AUDIT_URL, label: 'Audit', current: false, description: 'Private audit packs & workspaces' }]
    : []),
];

function routeContains(pathname: string, href: string): boolean {
  return href !== '/' && pathname.startsWith(`${href}/`);
}

export function linkCurrent(href: string, pathname: string): 'page' | 'true' | undefined {
  if (pathname === href) return 'page';
  if (routeContains(pathname, href)) return 'true';
  if (href === '/' && RECORD_ROUTES.some((route) => pathname === route || routeContains(pathname, route))) {
    return 'true';
  }
  return undefined;
}

export function groupForPage(pathname: string): NavGroup | null {
  const groups = [...NAV_GROUPS, ABOUT_GROUP];
  const exact = groups.find((group) => group.links.some((link) => link.href === pathname));
  if (exact) return exact;
  return groups.find((group) => group.links.some((link) => Boolean(linkCurrent(link.href, pathname)))) ?? null;
}
