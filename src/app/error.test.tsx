import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RouteError from './error';

describe('RouteError', () => {
  it('renders the branded recovery state inside an alert region', () => {
    render(<RouteError error={new Error('boom')} retry={vi.fn()} />);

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
    render(<RouteError error={new Error('boom')} retry={retry} />);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the heading on mount so keyboard users keep their place', () => {
    render(<RouteError error={new Error('boom')} retry={vi.fn()} />);

    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('does not render the thrown error message', () => {
    render(<RouteError error={new Error('internal-db-7 connection timed out')} retry={vi.fn()} />);

    expect(screen.queryByText(/internal-db-7/)).toBeNull();
  });
});