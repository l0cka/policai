'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function RouteError({ retry }: { error: unknown; retry: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div role="alert" className="container mx-auto px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
      <p className="page-eyebrow">Unexpected error</p>
      <h1 ref={headingRef} tabIndex={-1} className="page-title mt-2">
        Something went wrong on this page.
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
        An unexpected error interrupted this page. Trying again re-renders it, and any
        filters you applied live in the address bar, so they survive the retry.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button size="sm" className="pointer-coarse:h-11" onClick={retry}>
          Try again
        </Button>
        <Button asChild size="sm" variant="outline" className="pointer-coarse:h-11">
          <Link href="/">Return to the policy register</Link>
        </Button>
      </div>
    </div>
  );
}