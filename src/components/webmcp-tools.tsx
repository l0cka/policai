'use client';

import { useEffect } from 'react';
import type { WebMcpModelContext } from './webmcp-tool-registry';

export function WebMcpTools() {
  useEffect(() => {
    const modelContext = (
      document as Document & { modelContext?: WebMcpModelContext }
    ).modelContext;
    if (!modelContext) return;

    const controller = new AbortController();
    void import('./webmcp-tool-registry')
      .then(({ registerPolicaiWebMcpTools }) =>
        registerPolicaiWebMcpTools(
          modelContext,
          window.fetch.bind(window),
          controller.signal,
        ),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn('Policai WebMCP tool registration failed', error);
        }
      });

    return () => controller.abort();
  }, []);

  return null;
}