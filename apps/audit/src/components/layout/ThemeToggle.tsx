'use client';

import { useRef, useSyncExternalStore } from 'react';
import { IconMonitor, IconMoon, IconSun } from '@/components/icons';
import { THEME_STORAGE_KEY } from '@/components/layout/theme-init';

export type ThemeChoice = 'light' | 'dark' | 'system';

const THEME_EVENT = 'policai-audit:theme';

const OPTIONS: Array<{
  value: ThemeChoice;
  label: string;
  Icon: typeof IconSun;
}> = [
  { value: 'light', label: 'Light', Icon: IconSun },
  { value: 'system', label: 'System', Icon: IconMonitor },
  { value: 'dark', label: 'Dark', Icon: IconMoon },
];

function subscribe(onStoreChange: () => void) {
  window.addEventListener(THEME_EVENT, onStoreChange);
  return () => window.removeEventListener(THEME_EVENT, onStoreChange);
}

function getSnapshot(): ThemeChoice {
  const theme = document.documentElement.dataset.theme;
  return theme === 'light' || theme === 'dark' ? theme : 'system';
}

function getServerSnapshot(): ThemeChoice {
  return 'system';
}

function applyThemeChoice(value: ThemeChoice) {
  if (value === 'system') {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = value;
  }

  try {
    if (value === 'system') {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, value);
    }
  } catch {}

  window.dispatchEvent(new Event(THEME_EVENT));
}

export interface ThemeToggleProps {
  className?: string;
  label?: string;
  size?: 'default' | 'compact';
}

export function ThemeToggle({
  className,
  label = 'Colour theme',
  size = 'default',
}: ThemeToggleProps) {
  const choice = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const classes = [
    'theme-toggle',
    size === 'compact' ? 'theme-toggle--compact' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} role="radiogroup" aria-label={label}>
      {OPTIONS.map(({ value, label: optionLabel, Icon }, index) => {
        const active = choice === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={optionLabel}
            title={optionLabel}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            tabIndex={active ? 0 : -1}
            onKeyDown={(event) => {
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? OPTIONS.length - 1
                    : event.key === 'ArrowRight' || event.key === 'ArrowDown'
                      ? (index + 1) % OPTIONS.length
                      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                        ? (index + OPTIONS.length - 1) % OPTIONS.length
                        : null;
              if (next === null) return;
              event.preventDefault();
              applyThemeChoice(OPTIONS[next].value);
              buttons.current[next]?.focus();
            }}
            onClick={() => applyThemeChoice(value)}
            className="theme-toggle-btn"
          >
            <Icon size={14} strokeWidth={1.9} />
          </button>
        );
      })}
    </div>
  );
}
