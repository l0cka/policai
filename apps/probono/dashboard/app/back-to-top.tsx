'use client';

import { useEffect, useState } from 'react';
import { ArrowUp } from './icons';

const SHOW_AFTER_PX = 300;

function smoothScrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

export default function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const update = () => setVisible(window.scrollY > SHOW_AFTER_PX);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      className="back-to-top"
      aria-label="Scroll to top"
      data-print-hidden
      onClick={() => {
        document.getElementById('main-content')?.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: smoothScrollBehavior() });
      }}
    >
      <ArrowUp />
    </button>
  );
}
