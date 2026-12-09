/* @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/public-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/public-api')>()),
  checkPublicApiRequest: vi.fn(async () => null),
}));

const { getPublicCourtRequirements } = vi.hoisted(() => ({
  getPublicCourtRequirements: vi.fn(),
}));

vi.mock('@/lib/court-requirements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/court-requirements')>()),
  getPublicCourtRequirements,
}));

function requirement(id: string) {
  return {
    id,
    policyId: 'p1',
    actor: 'Legal practitioners',
    modality: 'must',
    action: 'Disclose AI use.',
    conditions: [],
    exceptions: [],
    topics: ['disclosure'],
    source: { url: 'https://example.gov.au/p1', contentHash: 'a'.repeat(64), locator: 'para 1', quote: 'Practitioners must disclose.' },
    extraction: { method: 'local-model', model: 'internal', extractedAt: '2026-11-01T00:00:00.000Z' },
    verification: { status: 'verified', checkedBy: 'Daniel Alkurdi', notes: 'internal' },
    policy: { id: 'p1', title: 'Practice Note', jurisdiction: 'nsw' },
  };
}

describe('/api/court-requirements', () => {
  beforeEach(() => {
    getPublicCourtRequirements.mockReset();
    getPublicCourtRequirements.mockResolvedValue([requirement('r1')]);
  });

  it('serves shown fields and the policy stub, never extraction, verification or the source content hash', async () => {
    const { GET } = await import('./route');
    const response = await GET(new Request('https://policai.org/api/court-requirements'));
    const body = await response.json();
    expect(body.data).toEqual([
      {
        id: 'r1',
        policyId: 'p1',
        actor: 'Legal practitioners',
        modality: 'must',
        action: 'Disclose AI use.',
        conditions: [],
        exceptions: [],
        topics: ['disclosure'],
        source: { url: 'https://example.gov.au/p1', locator: 'para 1', quote: 'Practitioners must disclose.' },
        policy: { id: 'p1', title: 'Practice Note', jurisdiction: 'nsw' },
      },
    ]);
  });

  it('serves later pages with offset while keeping the full total', async () => {
    getPublicCourtRequirements.mockResolvedValue([
      requirement('r1'),
      requirement('r2'),
      requirement('r3'),
    ]);
    const { GET } = await import('./route');
    const response = await GET(new Request('https://policai.org/api/court-requirements?limit=2&offset=1'));
    const body = await response.json();
    expect(body.data.map((r: { id: string }) => r.id)).toEqual(['r2', 'r3']);
    expect(body.total).toBe(3);
  });

  it('returns an empty page when offset is past the end', async () => {
    const { GET } = await import('./route');
    const response = await GET(new Request('https://policai.org/api/court-requirements?offset=10'));
    const body = await response.json();
    expect(body.data).toEqual([]);
    expect(body.total).toBe(1);
  });

  it('rejects a negative or fractional offset', async () => {
    const { GET } = await import('./route');
    for (const offset of ['-1', '1.5']) {
      const response = await GET(new Request(`https://policai.org/api/court-requirements?offset=${offset}`));
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: 'Offset must be an integer of 0 or more.',
        success: false,
      });
    }
    expect(getPublicCourtRequirements).not.toHaveBeenCalled();
  });
});