export const LEGAL_BOUNDARY_NOTE =
  'Audit-readiness and record-keeping infrastructure, not legal advice. Readiness statuses record internal evidence and human attestations; verify primary official instruments for scope, commencement, and current obligations.';

export const POLICAI_SITES = [
  {
    key: 'register',
    label: 'Register',
    description: 'Public AI rules register',
    href: 'https://policai.org',
  },
  {
    key: 'a2j',
    label: 'A2J',
    description: 'Access to justice radar',
    href: 'https://a2j.policai.org',
  },
  {
    key: 'audit',
    label: 'Audit',
    description: 'Private audit packs & workspaces',
    href: 'https://audit.policai.org',
  },
] as const;

export const CURRENT_SITE = 'audit';
