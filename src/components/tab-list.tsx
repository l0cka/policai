'use client';

import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem<T extends string> {
  id: T;
  label: string;
}

export function tabPanelId(baseId: string, id: string): string {
  return `${baseId}-panel-${id}`;
}

export function TabList<T extends string>({
  baseId,
  ariaLabel,
  items,
  activeId,
  onSelect,
  className,
  itemClassName,
  renderCount,
}: {
  baseId: string;
  ariaLabel: string;
  items: Array<TabItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  className?: string;
  itemClassName: (selected: boolean) => string;
  renderCount?: (item: TabItem<T>) => ReactNode;
}) {
  const buttonRefs = useRef(new Map<T, HTMLButtonElement>());

  const selectTab = (id: T) => {
    onSelect(id);
    buttonRefs.current.get(id)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: T) => {
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return;
    const target =
      event.key === 'ArrowRight'
        ? items[(index + 1) % items.length]
        : event.key === 'ArrowLeft'
          ? items[(index - 1 + items.length) % items.length]
          : event.key === 'Home'
            ? items[0]
            : event.key === 'End'
              ? items[items.length - 1]
              : null;
    if (!target) return;
    event.preventDefault();
    selectTab(target.id);
  };

  return (
    <div className={className} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const selected = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(element) => {
              if (element) buttonRefs.current.set(item.id, element);
              else buttonRefs.current.delete(item.id);
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${item.id}`}
            aria-selected={selected}
            aria-controls={tabPanelId(baseId, item.id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(item.id)}
            onKeyDown={(event) => onKeyDown(event, item.id)}
            className={itemClassName(selected)}
          >
            {item.label}
            {renderCount ? renderCount(item) : null}
          </button>
        );
      })}
    </div>
  );
}