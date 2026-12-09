import { createHash } from 'node:crypto';
import { fireEvent, render, screen } from '@testing-library/react';
import { startAuthentication } from '@simplewebauthn/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApproveWithPasskey } from './approve-with-passkey';

vi.mock('@simplewebauthn/browser', () => ({ startAuthentication: vi.fn() }));

let query = '';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(query) }));

const HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0';
const SUBJECT = `source-review:rev-main:${HASH}`;
const CREDENTIAL = {
  id: 'cred-1',
  response: {
    authenticatorData: 'auth-data',
    clientDataJSON: 'client-data',
    signature: 'signature',
    userHandle: 'user-handle',
  },
};

const startAuth = vi.mocked(startAuthentication);

function fetchResponse(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({ status, json: async () => body });
}

beforeEach(() => {
  query = `subject=${encodeURIComponent(SUBJECT)}`;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ApproveWithPasskey', () => {
  it('refuses to sign when the link names nothing parseable', () => {
    query = '';
    render(<ApproveWithPasskey />);
    expect(screen.getByText('This link does not name anything to approve.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('refuses a subject whose hash is not 64 hex characters', () => {
    query = 'subject=source-review%3Arev-main%3Adeadbeef';
    render(<ApproveWithPasskey />);
    expect(screen.getByText('This link does not name anything to approve.')).toBeInTheDocument();
  });

  it('describes a source review with its record and proposal code', () => {
    render(<ApproveWithPasskey />);
    expect(screen.getByText('Decision')).toBeInTheDocument();
    expect(screen.getByText('Publish source review')).toBeInTheDocument();
    expect(screen.getByText('Record')).toBeInTheDocument();
    expect(screen.getByText('rev-main')).toBeInTheDocument();
    expect(screen.getByText('a1b2 c3d4 e5f6 0718')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve with passkey' })).toBeEnabled();
  });

  it('describes a reconfirm batch differently from a review batch', () => {
    query = `subject=${encodeURIComponent(`reconfirm:batch-2026-12-01:${HASH}`)}`;
    const { unmount } = render(<ApproveWithPasskey />);
    expect(screen.getByText('Re-confirm register batch')).toBeInTheDocument();
    expect(screen.getByText('batch-2026-12-01')).toBeInTheDocument();
    unmount();

    query = `subject=${encodeURIComponent(`source-review-batch:batch-2026-12-02:${HASH}`)}`;
    render(<ApproveWithPasskey />);
    expect(screen.getByText('Publish source review batch')).toBeInTheDocument();
    expect(screen.getByText('batch-2026-12-02')).toBeInTheDocument();
  });

  it('signs the exact subject and announces the approving reviewer', async () => {
    startAuth.mockResolvedValue(CREDENTIAL as unknown as Awaited<ReturnType<typeof startAuthentication>>);
    const fetchMock = fetchResponse(200, { success: true, reviewer: 'Daniel Alkurdi' });
    vi.stubGlobal('fetch', fetchMock);
    render(<ApproveWithPasskey />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve with passkey' }));

    await vi.waitFor(() => expect(startAuth).toHaveBeenCalledTimes(1));
    expect(startAuth).toHaveBeenCalledWith({
      optionsJSON: {
        challenge: createHash('sha256').update(SUBJECT).digest('base64url'),
        rpId: 'policai.org',
        userVerification: 'required',
        allowCredentials: [],
        timeout: 120_000,
      },
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: SUBJECT,
        response: { id: CREDENTIAL.id, ...CREDENTIAL.response },
      }),
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Approved by Daniel Alkurdi. You can close this page.',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('holds the button in a signing state while the authenticator is pending', async () => {
    let resolveAuth: (credential: typeof CREDENTIAL) => void = () => {};
    startAuth.mockReturnValue(
      new Promise<typeof CREDENTIAL>((resolve) => {
        resolveAuth = resolve;
      }) as unknown as ReturnType<typeof startAuthentication>,
    );
    vi.stubGlobal('fetch', fetchResponse(200, { success: true, reviewer: 'Daniel Alkurdi' }));
    render(<ApproveWithPasskey />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve with passkey' }));
    const signing = await screen.findByRole('button', { name: 'Waiting for your passkey…' });
    expect(signing).toBeDisabled();

    resolveAuth(CREDENTIAL);
    expect(await screen.findByRole('status')).toHaveTextContent('Approved by Daniel Alkurdi.');
  });

  it('surfaces the server refusal message as an alert', async () => {
    startAuth.mockResolvedValue(CREDENTIAL as unknown as Awaited<ReturnType<typeof startAuthentication>>);
    vi.stubGlobal('fetch', fetchResponse(403, { success: false, error: 'signature does not verify' }));
    render(<ApproveWithPasskey />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve with passkey' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('signature does not verify');
    expect(screen.getByRole('button', { name: 'Approve with passkey' })).toBeEnabled();
  });

  it('falls back to the refusal status when the server sends no message', async () => {
    startAuth.mockResolvedValue(CREDENTIAL as unknown as Awaited<ReturnType<typeof startAuthentication>>);
    vi.stubGlobal('fetch', fetchResponse(500, { success: false }));
    render(<ApproveWithPasskey />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve with passkey' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The approval was refused (500)');
  });

  it('reports an authenticator failure without posting anything', async () => {
    startAuth.mockRejectedValue(new Error('The operation either timed out or was not allowed.'));
    const fetchMock = fetchResponse(200, { success: true });
    vi.stubGlobal('fetch', fetchMock);
    render(<ApproveWithPasskey />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve with passkey' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The operation either timed out or was not allowed.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stringifies a non-Error authenticator failure', async () => {
    startAuth.mockRejectedValue('authenticator vanished');
    render(<ApproveWithPasskey />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve with passkey' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('authenticator vanished');
  });
});