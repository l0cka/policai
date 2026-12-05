'use client';

import { useRef } from 'react';
import { useSearchShortcut } from './search-shortcut';

export function RadarSearchInput({ id, defaultValue }: { id: string; defaultValue: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(inputRef);
  return (
    <input
      ref={inputRef}
      id={id}
      type="search"
      name="q"
      maxLength={300}
      placeholder="Search signals or sources"
      defaultValue={defaultValue}
    />
  );
}