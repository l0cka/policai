import { describe, expect, it } from 'vitest';
import type { AuditCatalog } from '@/lib/obligations';
import { GET } from './route';

describe('GET /data/audit-catalog.json', () => {
  it('returns a hashed public catalog containing verified policies, reviewed scopes, and verified obligations', async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const catalog = (await response.json()) as AuditCatalog;

    expect(catalog.catalogVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(catalog.policies.length).toBeGreaterThan(50);
    expect(catalog.ruleScopes.length).toBeGreaterThan(50);
    expect(catalog.obligations.length).toBeGreaterThan(400);
    expect(
      catalog.ruleScopes.every((scope) => scope.review.status === 'reviewed'),
    ).toBe(true);
    expect(
      catalog.obligations.some(
        (obligation) => obligation.id === 'privacy-act-app-1-7-automated-decisions',
      ),
    ).toBe(false);
  });
});
