import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyTextToClipboard } from './clipboard';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubClipboard(writeText: unknown) {
  vi.stubGlobal('navigator', { clipboard: writeText === undefined ? undefined : { writeText } });
}

function stubExecCommand(result: boolean | (() => boolean)) {
  const execCommand = vi.fn(() => (typeof result === 'function' ? result() : result));
  vi.stubGlobal('document', {
    activeElement: null,
    createElement: () => ({ style: {}, setAttribute: () => {}, select: () => {}, remove: () => {} }),
    body: { appendChild: () => {} },
    execCommand,
  });
  return execCommand;
}

describe('copyTextToClipboard', () => {
  it('returns true and writes through navigator.clipboard when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    await expect(copyTextToClipboard('hello')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('falls back to selection copy when the clipboard API is missing', async () => {
    stubClipboard(undefined);
    const execCommand = stubExecCommand(true);
    await expect(copyTextToClipboard('hello')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('falls back to selection copy when writeText rejects', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    const execCommand = stubExecCommand(true);
    await expect(copyTextToClipboard('hello')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('returns false when both paths fail', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    stubExecCommand(false);
    await expect(copyTextToClipboard('hello')).resolves.toBe(false);
  });

  it('returns false when execCommand throws', async () => {
    stubClipboard(undefined);
    stubExecCommand(() => {
      throw new Error('not supported');
    });
    await expect(copyTextToClipboard('hello')).resolves.toBe(false);
  });

  it('restores keyboard focus to the trigger after selection copy', async () => {
    stubClipboard(undefined);
    const doc = document as unknown as { execCommand?: unknown };
    const originalExecCommand = doc.execCommand;
    doc.execCommand = vi.fn(() => true);
    try {
      const button = document.createElement('button');
      document.body.appendChild(button);
      button.focus();
      const focusSpy = vi.spyOn(button, 'focus');
      await copyTextToClipboard('hello');
      expect(focusSpy).toHaveBeenCalled();
      expect(document.activeElement).toBe(button);
      button.remove();
    } finally {
      doc.execCommand = originalExecCommand;
    }
  });

  it('leaves focus untouched when the clipboard API succeeds', async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();
    const focusSpy = vi.spyOn(button, 'focus');
    await copyTextToClipboard('hello');
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
    button.remove();
  });
});