// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RouteError from './error';

vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return {
    default: (props: {
      href: string;
      className?: string;
      children?: import('react').ReactNode;
    }) => createElement('a', props),
  };
});

describe('RouteError', () => {
  afterEach(cleanup);

  it('renders the branded recovery state inside an alert region', () => {
    render(<RouteError error={new Error('boom')} retry={vi.fn()} />);

    expect(screen.getByRole('alert')).not.toBeNull();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Something went wrong on this page.' }),
    ).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Policai Audit home' }).getAttribute('href')).toBe(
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
    render(
      <RouteError error={new Error('hyperdrive connection refused for org_acme')} retry={vi.fn()} />,
    );

    expect(screen.queryByText(/hyperdrive/)).toBeNull();
    expect(screen.queryByText(/org_acme/)).toBeNull();
  });
});