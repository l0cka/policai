import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebMcpTools } from './webmcp-tools';

const { registerPolicaiWebMcpTools } = vi.hoisted(() => ({
  registerPolicaiWebMcpTools: vi.fn(),
}));

vi.mock('./webmcp-tool-registry', () => ({
  registerPolicaiWebMcpTools,
}));

function stubModelContext() {
  const modelContext = { registerTool: vi.fn(async () => {}) };
  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    value: modelContext,
  });
  return modelContext;
}

describe('WebMcpTools', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'fetch', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'modelContext');
  });

  it('stays silent when the browser exposes no model context', async () => {
    render(<WebMcpTools />);
    await act(async () => {});
    expect(registerPolicaiWebMcpTools).not.toHaveBeenCalled();
  });

  it('registers the lazily loaded tools with a live abort signal', async () => {
    const modelContext = stubModelContext();
    render(<WebMcpTools />);
    await waitFor(() => {
      expect(registerPolicaiWebMcpTools).toHaveBeenCalledTimes(1);
    });

    const [context, fetchImpl, signal] = registerPolicaiWebMcpTools.mock.calls[0];
    expect(context).toBe(modelContext);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(false);

    await (fetchImpl as (url: string) => Promise<unknown>)('/probe');
    expect(window.fetch).toHaveBeenCalledWith('/probe');
  });

  it('aborts the registration when the component unmounts', async () => {
    stubModelContext();
    const { unmount } = render(<WebMcpTools />);
    await waitFor(() => {
      expect(registerPolicaiWebMcpTools).toHaveBeenCalledTimes(1);
    });

    const signal = registerPolicaiWebMcpTools.mock.calls[0][2] as AbortSignal;
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it('warns when registration fails while the component is mounted', async () => {
    stubModelContext();
    const failure = new Error('registration rejected');
    registerPolicaiWebMcpTools.mockRejectedValueOnce(failure);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    render(<WebMcpTools />);
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        'Policai WebMCP tool registration failed',
        failure,
      );
    });

    warn.mockRestore();
  });
});