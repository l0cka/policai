import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import GlobalError from './global-error';
import { THEME_STORAGE_KEY } from '@/components/layout/theme-init';

describe('GlobalError', () => {
  it('renders the branded recovery state inside an alert region', () => {
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />);

    expect(screen.getByRole('alert')).not.toBeNull();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Something went wrong on this page.' }),
    ).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Return to the policy register' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('calls retry when Try again is clicked', () => {
    const retry = vi.fn();
    render(<GlobalError error={new Error('boom')} retry={retry} />);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the heading on mount so keyboard users keep their place', () => {
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />);

    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('does not render the thrown error message', () => {
    render(
      <GlobalError error={new Error('internal-db-7 connection timed out')} retry={vi.fn()} />,
    );

    expect(screen.queryByText(/internal-db-7/)).toBeNull();
  });

  it('ships the recovery CSS in a style element rather than a script', () => {
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />, {
      baseElement: document.body,
    });

    const style = Array.from(document.head.querySelectorAll('style')).find((el) =>
      el.textContent?.includes('color-scheme: light dark'),
    );
    expect(style).toBeDefined();
    expect(style?.textContent).toContain('.button-outline');
    const scriptWithCss = Array.from(document.head.querySelectorAll('script')).find((script) =>
      script.innerHTML.includes('color-scheme'),
    );
    expect(scriptWithCss).toBeUndefined();
  });

  it('applies the saved theme before the page paints', () => {
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />, {
      baseElement: document.body,
    });

    const themeScript = Array.from(document.querySelectorAll('script')).find((script) =>
      script.innerHTML.includes(THEME_STORAGE_KEY),
    );
    expect(themeScript).toBeDefined();
    expect(themeScript?.innerHTML).toContain("document.documentElement.dataset.theme");
  });
});