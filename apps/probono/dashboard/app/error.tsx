'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';

export default function RouteError({ reset }: { error: Error; reset: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div role="alert">
      <header className="page-bar">
        <div className="page-bar-title">
          <h1 ref={headingRef} tabIndex={-1}>
            Something went wrong on this page
          </h1>
          <span className="page-count">Error</span>
        </div>
        <div className="page-bar-actions">
          <button type="button" className="button" onClick={reset}>
            Try again
          </button>
          <Link href="/" className="button">
            Return to the feed
          </Link>
        </div>
      </header>
      <p className="page-intro">
        An unexpected error interrupted this page. Trying again re-renders it, and the search
        and filters you applied live in the address bar, so they survive the retry.
      </p>
    </div>
  );
}