import { afterEach, describe, expect, it } from 'vitest';
import { smoothScrollBehavior } from './scroll';

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: () => ({ matches }),
  });
}

describe('smoothScrollBehavior', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('allows smooth scrolling while motion is not reduced', () => {
    stubMatchMedia(false);
    expect(smoothScrollBehavior()).toBe('smooth');
  });

  it('falls back to instant scrolling when reduced motion is requested', () => {
    stubMatchMedia(true);
    expect(smoothScrollBehavior()).toBe('auto');
  });
});