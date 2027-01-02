'use client';

import { useState, useEffect } from 'react';
import { ArrowUp } from 'lucide-react';
import { smoothScrollBehavior } from '@/lib/scroll';
import { Button } from './button';

export function BackToTop() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const toggleVisibility = () => {
      setIsVisible(window.scrollY > 300);
    };

    window.addEventListener('scroll', toggleVisibility, { passive: true });

    return () => {
      window.removeEventListener('scroll', toggleVisibility);
    };
  }, []);

  const scrollToTop = () => {
    document.getElementById('main-content')?.focus({ preventScroll: true });
    window.scrollTo({
      top: 0,
      behavior: smoothScrollBehavior(),
    });
  };

  return (
    <>
      {isVisible && (
        <Button
          onClick={scrollToTop}
          variant="outline"
          size="icon"
          data-print-hidden
          className="fixed bottom-[calc(var(--phone-bar)+1rem)] right-4 z-30 md:right-8 lg:bottom-8 lg:z-50 size-11 rounded-full border-[var(--rule)] bg-card text-foreground shadow-[var(--shadow-raise)] hover:border-primary hover:bg-card hover:text-primary hover:shadow-[var(--shadow-lift)] transition-all"
          aria-label="Scroll to top"
        >
          <ArrowUp className="h-5 w-5" />
        </Button>
      )}
    </>
  );
}
