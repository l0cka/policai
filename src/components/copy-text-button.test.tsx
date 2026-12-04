import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyTextButton } from './copy-text-button';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (document as { execCommand?: unknown }).execCommand;
});

describe('CopyTextButton', () => {
  it('copies the text and announces the result through its live region', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<CopyTextButton text="Act 2024" label="Copy the citation" />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy the citation' }));
    expect(writeText).toHaveBeenCalledWith('Act 2024');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(screen.getByText('Copied').closest('[aria-live]')).not.toBeNull();
  });

  it('shows a failed state when both copy paths fail', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    (document as unknown as { execCommand: (command: string) => boolean }).execCommand = vi.fn(() => false);
    render(<CopyTextButton text="Act 2024" label="Copy the citation" />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy the citation' }));
    expect(await screen.findByText('Copy failed')).toBeInTheDocument();
  });

  it('falls back to selection copy when the clipboard API is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const execCommand = vi.fn(() => true);
    (document as unknown as { execCommand: (command: string) => boolean }).execCommand = execCommand;
    render(<CopyTextButton text="Act 2024" label="Copy the citation" />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy the citation' }));
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });
});