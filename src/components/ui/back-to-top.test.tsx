import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackToTop } from './back-to-top';

function setScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', { configurable: true, value });
}

describe('BackToTop', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stays hidden at the top of the page', () => {
    setScrollY(0);
    render(<BackToTop />);
    expect(screen.queryByRole('button', { name: 'Scroll to top' })).toBeNull();
  });

  it('appears once the page is scrolled past the threshold', () => {
    setScrollY(301);
    render(<BackToTop />);
    fireEvent.scroll(window);
    const button = screen.getByRole('button', { name: 'Scroll to top' });
    expect(button).toHaveAttribute('data-print-hidden');
  });

  it('stays hidden at exactly the threshold', () => {
    setScrollY(300);
    render(<BackToTop />);
    fireEvent.scroll(window);
    expect(screen.queryByRole('button', { name: 'Scroll to top' })).toBeNull();
  });

  it('hides again when the page is scrolled back up', () => {
    setScrollY(500);
    render(<BackToTop />);
    fireEvent.scroll(window);
    expect(screen.getByRole('button', { name: 'Scroll to top' })).toBeInTheDocument();
    setScrollY(100);
    fireEvent.scroll(window);
    expect(screen.queryByRole('button', { name: 'Scroll to top' })).toBeNull();
  });

  it('scrolls smoothly to the top when activated', () => {
    setScrollY(500);
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<BackToTop />);
    fireEvent.scroll(window);
    fireEvent.click(screen.getByRole('button', { name: 'Scroll to top' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('removes its scroll listener on unmount', () => {
    const removeEventListener = vi.spyOn(window, 'removeEventListener');
    setScrollY(500);
    const view = render(<BackToTop />);
    expect(removeEventListener).not.toHaveBeenCalled();
    view.unmount();
    expect(removeEventListener).toHaveBeenCalledWith('scroll', expect.any(Function));
  });
});