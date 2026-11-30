import { describe, expect, it } from 'vitest';
import { GET } from './route';

describe('GET /api/rule-finder', () => {
  it('returns reviewed rules grouped by legal force for valid audiences and jurisdictions', async () => {
    const response = await GET(
      new Request('https://policai.org/api/rule-finder?who=privacy_act_entity&j=nsw'),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: Array<{ force: string; rules: Array<{ policy: { id: string } }> }>;
      total: number;
      success: boolean;
    };
    expect(body.success).toBe(true);
    expect(body.total).toBeGreaterThan(0);
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('rejects unknown audience keys with HTTP 400', async () => {
    const response = await GET(
      new Request('https://policai.org/api/rule-finder?who=not_a_real_audience'),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toContain('Invalid audience');
  });

  it('rejects invalid state/territory jurisdictions with HTTP 400', async () => {
    const response = await GET(
      new Request('https://policai.org/api/rule-finder?j=federal'),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toContain('Invalid state or territory jurisdiction');
  });
});
