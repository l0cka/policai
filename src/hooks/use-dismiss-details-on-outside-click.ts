'use client';

import { useEffect, type RefObject } from 'react';

export function useDismissDetailsOnOutsideClick(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const dismiss = (event: MouseEvent) => {
      const root = ref.current;
      if (!root) return;
      const target = event.target as Node;
      const menus: HTMLDetailsElement[] = [];
      if (root instanceof HTMLDetailsElement && root.open) menus.push(root);
      for (const menu of root.querySelectorAll<HTMLDetailsElement>('details[open]')) {
        menus.push(menu);
      }
      for (const menu of menus) {
        if (!menu.contains(target)) menu.open = false;
      }
    };
    document.addEventListener('click', dismiss);
    return () => document.removeEventListener('click', dismiss);
  }, [ref]);
}