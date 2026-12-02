import { afterEach, describe, expect, it, vi } from 'vitest';

const mockGetCloudflareContext = vi.fn();

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => mockGetCloudflareContext(),
}));

import { resolveConnectionString } from './db';

describe('resolveConnectionString', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  afterEach(() => {
    vi.clearAllMocks();
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    } else {
      Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  it('prefers an explicit env Hyperdrive binding', () => {
    process.env.DATABASE_URL = 'postgres://local/db';
    expect(
      resolveConnectionString({
        HYPERDRIVE_AUDIT: { connectionString: 'postgres://explicit/db' },
      }),
    ).toBe('postgres://explicit/db');
    expect(mockGetCloudflareContext).not.toHaveBeenCalled();
  });

  it('reads HYPERDRIVE_AUDIT from Cloudflare context when running on Workers', () => {
    delete process.env.DATABASE_URL;
    Object.defineProperty(globalThis, 'navigator', {
      value: { userAgent: 'Cloudflare-Workers' },
      configurable: true,
    });
    mockGetCloudflareContext.mockReturnValue({
      env: { HYPERDRIVE_AUDIT: { connectionString: 'postgres://hyperdrive/audit' } },
    });

    expect(resolveConnectionString()).toBe('postgres://hyperdrive/audit');
    expect(mockGetCloudflareContext).toHaveBeenCalledTimes(1);
  });

  it('falls back to DATABASE_URL outside Cloudflare Workers', () => {
    process.env.DATABASE_URL = '  postgres://local/audit  ';
    Object.defineProperty(globalThis, 'navigator', {
      value: { userAgent: 'Node.js/22' },
      configurable: true,
    });

    expect(resolveConnectionString()).toBe('postgres://local/audit');
    expect(mockGetCloudflareContext).not.toHaveBeenCalled();
  });

  it('throws when neither Hyperdrive nor DATABASE_URL is configured', () => {
    delete process.env.DATABASE_URL;
    Object.defineProperty(globalThis, 'navigator', {
      value: { userAgent: 'Node.js/22' },
      configurable: true,
    });

    expect(() => resolveConnectionString()).toThrow(
      'DATABASE_URL or HYPERDRIVE_AUDIT binding is required',
    );
  });
});
