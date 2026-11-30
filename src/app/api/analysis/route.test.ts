import { describe, expect, it } from 'vitest';
import { GET } from './route';

describe('GET /api/analysis', () => {
  it('returns published analysis article metadata without raw markdown bodies', async () => {
    const response = await GET(
      new Request('https://policai.org/api/analysis?type=explainer'),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: Array<Record<string, unknown>>;
      total: number;
      success: boolean;
    };
    expect(body.success).toBe(true);
    expect(body.total).toBe(body.data.length);
    for (const item of body.data) {
      expect(item.type).toBe('explainer');
      expect(item.body).toBeUndefined();
    }
  });

  it('rejects invalid article types with HTTP 400', async () => {
    const response = await GET(
      new Request('https://policai.org/api/analysis?type=unknown'),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { success: boolean };
    expect(body.success).toBe(false);
  });

  it('rejects overly long search strings with HTTP 400', async () => {
    const response = await GET(
      new Request(`https://policai.org/api/analysis?search=${'a'.repeat(201)}`),
    );
    expect(response.status).toBe(400);
  });
});
