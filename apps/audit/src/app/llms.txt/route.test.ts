import { describe, expect, it } from 'vitest';
import { GET } from './route';

describe('GET /llms.txt', () => {
  it('documents remote MCP, /api/v1/* Bearer auth, Human-Attestation Guardrail, and public policai.org link', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');

    const text = await res.text();
    expect(text).toContain('https://audit.policai.org/mcp');
    expect(text).toContain('/api/v1/assessments');
    expect(text).toContain('/api/v1/drift');
    expect(text).toContain('/api/v1/reviews');
    expect(text).toContain('Bearer pa_live_');
    expect(text).toContain('Human-Attestation Guardrail');
    expect(text).toContain('evidence_recorded');
    expect(text).toContain('not_applicable_documented');
    expect(text).toContain('https://policai.org/llms.txt');
    expect(text).toContain('not legal advice');
  });
});
