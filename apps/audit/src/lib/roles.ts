export type OrgRole = 'owner' | 'auditor' | 'contributor' | 'viewer';

const ROLE_RANK: Readonly<Record<OrgRole, number>> = {
  viewer: 1,
  contributor: 2,
  auditor: 3,
  owner: 4,
};

export function isOrgRole(value: unknown): value is OrgRole {
  return value === 'owner' || value === 'auditor' || value === 'contributor' || value === 'viewer';
}

export function hasMinimumRole(role: OrgRole, minimum: OrgRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}
