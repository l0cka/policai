'use client';

import { useEffect, type RefObject } from 'react';

export function useSearchShortcut(ref: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey;
      const chord = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey;
      if (!slash && !chord) return;
      if (event.isComposing) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        if (target.closest('[contenteditable]')) return;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
        if (target.closest('[role="dialog"]')) return;
      }
      const input = ref.current;
      if (!input?.isConnected) return;
      event.preventDefault();
      input.focus();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [ref]);
}