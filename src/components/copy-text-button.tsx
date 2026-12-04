'use client';

import { Check, Copy } from 'lucide-react';
import { useCopyStatus } from '@/hooks/use-copy-status';

const STATUS_TEXT = {
  idle: 'Copy',
  copied: 'Copied',
  failed: 'Copy failed',
} as const;

export function CopyTextButton({ text, label }: { text: string; label: string }) {
  const { status, copy } = useCopyStatus();
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => copy(text)}
      className="inline-flex min-h-8 shrink-0 items-center gap-2 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-[var(--row-hover)] hover:text-foreground pointer-coarse:min-h-11"
    >
      {status === 'copied' ? <Check aria-hidden className="h-4 w-4 text-[var(--trust)]" /> : <Copy aria-hidden className="h-4 w-4" />}
      <span aria-live="polite">{STATUS_TEXT[status]}</span>
    </button>
  );
}
