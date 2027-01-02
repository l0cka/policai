'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** A filter strip that swipes on a phone and opens with the current link in view. */
export function ScrollStrip({ label, children }: { label: string; children: ReactNode }) {
  const strip = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = strip.current;
    // With "All" and "Opportunities" both on, the later one is the one off screen.
    const current = nav ? [...nav.querySelectorAll<HTMLElement>('[aria-current]')].at(-1) : undefined;
    if (!nav || !current) return;
    nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
  }, [children]);

  return (
    <nav ref={strip} className="filters" aria-label={label}>
      {children}
    </nav>
  );
}
