'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';

export default function RouteError({ retry }: { error: unknown; retry: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <main id="main-content" className="container site-main">
      <div role="alert" className="page-intro">
        <div className="page-intro-copy">
          <p className="page-eyebrow">Unexpected error</p>
          <h1 ref={headingRef} tabIndex={-1} className="page-title">
            Something went wrong on this page.
          </h1>
          <p className="page-intro-lead">
            An unexpected error interrupted this page. Trying again re-renders it, so temporary
            failures usually recover on their own.
          </p>
        </div>
        <div className="page-intro-actions" data-print-hidden>
          <button type="button" className="btn" onClick={retry}>
            Try again
          </button>
          <Link href="/" className="btn btn-secondary">
            Policai Audit home
          </Link>
        </div>
      </div>
    </main>
  );
}