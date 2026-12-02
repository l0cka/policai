import { describe, expect, it, vi } from 'vitest';
import { createPostmarkTransport, createPostmarkTransportFromEnv } from './email';

describe('createPostmarkTransport', () => {
  it('posts transactional mail to Postmark outbound stream over native fetch', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ MessageID: 'pm-msg-123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as unknown as typeof fetch;

    const transport = createPostmarkTransport({
      serverToken: 'pm-token-test',
      from: 'Policai Audit <audit@policai.org>',
      fetchImpl,
    });

    const result = await transport.send({
      to: 'gc@firm.com.au',
      subject: 'Your Policai Audit Pack is ready',
      textBody: 'Download your pack.',
      tag: 'audit-pack',
    });

    expect(result).toEqual({ provider: 'postmark', messageId: 'pm-msg-123' });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.postmarkapp.com/email',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Postmark-Server-Token': 'pm-token-test',
        }),
      }),
    );
  });

  it('throws on non-OK Postmark responses', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response('Invalid server token', { status: 401 }),
    ) as unknown as typeof fetch;

    const transport = createPostmarkTransport({
      serverToken: 'bad-token',
      from: 'audit@policai.org',
      fetchImpl,
    });

    await expect(
      transport.send({
        to: 'gc@firm.com.au',
        subject: 'Test',
        textBody: 'Hello',
      }),
    ).rejects.toThrow('Postmark error (401)');
  });
});

describe('createPostmarkTransportFromEnv', () => {
  it('returns null without a server token and falls back to the default sender when AUDIT_FROM_EMAIL is blank', async () => {
    expect(createPostmarkTransportFromEnv({ POSTMARK_SERVER_TOKEN: '  ' })).toBeNull();

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ MessageID: 'pm-1' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const transport = createPostmarkTransportFromEnv({
        POSTMARK_SERVER_TOKEN: 'pm-token-test',
        AUDIT_FROM_EMAIL: '   ',
      });
      await transport!.send({ to: 'gc@firm.com.au', subject: 'S', textBody: 'B' });
      const init = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(JSON.parse(String(init[1].body)).From).toBe('Policai Audit <audit@policai.org>');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
