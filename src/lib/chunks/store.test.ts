import { afterEach, describe, expect, it, vi } from 'vitest';

const mockGetCloudflareContext = vi.fn();

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: (...args: unknown[]) => mockGetCloudflareContext(...args),
}));

import { getCorpusBindings } from './store';

describe('getCorpusBindings', () => {
  const originalPhase = process.env.NEXT_PHASE;

  afterEach(() => {
    mockGetCloudflareContext.mockReset();
    if (originalPhase === undefined) {
      delete process.env.NEXT_PHASE;
    } else {
      process.env.NEXT_PHASE = originalPhase;
    }
  });

  it('skips getCloudflareContext during Next.js production build phase', async () => {
    process.env.NEXT_PHASE = 'phase-production-build';
    const bindings = await getCorpusBindings();
    expect(bindings).toEqual({});
    expect(mockGetCloudflareContext).not.toHaveBeenCalled();
  });

  it('reads Cloudflare bindings outside production build phase', async () => {
    delete process.env.NEXT_PHASE;
    const r2 = { get: vi.fn() };
    const vectorize = { query: vi.fn() };
    const ai = { run: vi.fn() };
    mockGetCloudflareContext.mockResolvedValue({
      env: { CORPUS_R2: r2, VECTORIZE_CHUNKS: vectorize, AI: ai },
    });

    const bindings = await getCorpusBindings();
    expect(bindings).toEqual({ r2, vectorize, ai });
    expect(mockGetCloudflareContext).toHaveBeenCalledWith({ async: true });
  });
});
