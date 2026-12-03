'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

export function CopyTextButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }}
      className="inline-flex min-h-8 shrink-0 items-center gap-2 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-[var(--row-hover)] hover:text-foreground pointer-coarse:min-h-11"
    >
      {copied ? <Check aria-hidden className="h-4 w-4 text-[var(--trust)]" /> : <Copy aria-hidden className="h-4 w-4" />}
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}
