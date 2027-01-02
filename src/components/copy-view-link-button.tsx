'use client';

import { Check, Link2 } from 'lucide-react';
import { useCopyStatus } from '@/hooks/use-copy-status';
import { cn } from '@/lib/utils';

const STATUS_TEXT = { idle: 'Copy link', copied: 'Copied', failed: 'Copy failed' } as const;

export function CopyViewLinkButton({ className }: { className?: string }) {
  const { status, copy } = useCopyStatus();
  return (
    <button
      type="button"
      aria-label="Copy link to this view"
      onClick={() => copy(window.location.href)}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md font-medium text-primary transition-colors hover:bg-[var(--row-hover)]',
        className,
      )}
    >
      {status === 'copied' ? (
        <Check aria-hidden="true" className="h-3.5 w-3.5 text-[var(--trust)]" />
      ) : (
        <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
      )}
      <span aria-live="polite">{STATUS_TEXT[status]}</span>
    </button>
  );
}