import { fireEvent, render, screen } from '@testing-library/react';
import { startRegistration } from '@simplewebauthn/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RegisterPasskey } from './register-passkey';

vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn() }));

const register = vi.mocked(startRegistration);
const CREDENTIAL = { id: 'cred-1', type: 'public-key' };
const SETUP_CHALLENGE = 'cG9saWNhaS1lZGl0b3ItcGFzc2tleS1zZXR1cA';

function userIdOf(call: unknown[]): string {
  return (call[0] as unknown as { optionsJSON: { user: { id: string } } }).optionsJSON.user.id;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('RegisterPasskey', () => {
  it('starts from a create button and registers nothing', () => {
    render(<RegisterPasskey />);
    expect(screen.getByRole('button', { name: 'Create passkey' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(register).not.toHaveBeenCalled();
  });

  it('requests resident-key registration options for the Policai rp', async () => {
    register.mockResolvedValue(CREDENTIAL as unknown as Awaited<ReturnType<typeof startRegistration>>);
    render(<RegisterPasskey />);
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));

    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith({
      optionsJSON: {
        challenge: SETUP_CHALLENGE,
        rp: { id: 'policai.org', name: 'Policai' },
        user: {
          id: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
          name: 'Policai editor',
          displayName: 'Policai editor',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        attestation: 'none',
        timeout: 120_000,
      },
    });
    expect(await screen.findByLabelText('Passkey setup result')).toHaveValue(
      JSON.stringify(CREDENTIAL),
    );
  });

  it('shows the success message and a copy button after registration', async () => {
    register.mockResolvedValue(CREDENTIAL as unknown as Awaited<ReturnType<typeof startRegistration>>);
    render(<RegisterPasskey />);
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));

    expect(
      await screen.findByText('Passkey created. Copy this and paste it into the Policai project chat.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create passkey' })).toBeNull();
  });

  it('copies the serialized credential and announces the copied state', async () => {
    register.mockResolvedValue(CREDENTIAL as unknown as Awaited<ReturnType<typeof startRegistration>>);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<RegisterPasskey />);
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(JSON.stringify(CREDENTIAL));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('reports an authenticator rejection as an alert without a result', async () => {
    register.mockRejectedValue(new Error('User cancelled the operation.'));
    render(<RegisterPasskey />);
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('User cancelled the operation.');
    expect(screen.queryByLabelText('Passkey setup result')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create passkey' })).toBeEnabled();
  });

  it('stringifies a non-Error registration failure', async () => {
    register.mockRejectedValue('authenticator vanished');
    render(<RegisterPasskey />);
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('authenticator vanished');
  });

  it('generates a fresh random user id for every registration', async () => {
    register.mockResolvedValue(CREDENTIAL as unknown as Awaited<ReturnType<typeof startRegistration>>);
    const { unmount } = render(<RegisterPasskey />);
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));
    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    unmount();

    render(<RegisterPasskey />);
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));
    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(2));

    const [firstCall, secondCall] = register.mock.calls;
    const firstId = userIdOf(firstCall);
    const secondId = userIdOf(secondCall);
    expect(firstId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(secondId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(firstId).not.toBe(secondId);
  });
});