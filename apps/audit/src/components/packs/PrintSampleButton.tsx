'use client';

import { IconPrinter } from '@/components/icons';

export function PrintSampleButton() {
  return (
    <button
      type="button"
      className="btn btn-secondary"
      onClick={() => {
        if (typeof window !== 'undefined') window.print();
      }}
    >
      <IconPrinter size={16} />
      <span>Print / Save Sample PDF</span>
    </button>
  );
}
