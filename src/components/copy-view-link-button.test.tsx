import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyViewLinkButton } from './copy-view-link-button';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (document as { execCommand?: unknown }).execCommand;
});

describe('CopyViewLinkButton', () => {
  it('copies the current page URL and announces the result through its live region', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    window.history.replaceState(null, '', '/timeline?year=2026');
    render(<CopyViewLinkButton />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy link to this view' }));
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(writeText.mock.calls[0][0]).toContain('/timeline?year=2026');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(screen.getByText('Copied').closest('[aria-live]')).not.toBeNull();
  });

  it('reads the URL at click time, not at render time', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    window.history.replaceState(null, '', '/courts');
    render(<CopyViewLinkButton />);
    window.history.replaceState(null, '', '/courts?audience=community');

    fireEvent.click(screen.getByRole('button', { name: 'Copy link to this view' }));
    expect(writeText.mock.calls[0][0]).toContain('/courts?audience=community');
  });

  it('shows a failed state when both copy paths fail', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    (document as unknown as { execCommand: (command: string) => boolean }).execCommand = vi.fn(
      () => false,
    );
    render(<CopyViewLinkButton />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy link to this view' }));
    expect(await screen.findByText('Copy failed')).toBeInTheDocument();
  });
});