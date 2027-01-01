/* @vitest-environment node */

import { describe, expect, it } from 'vitest';
import {
  browserUserAgent,
  COLLECTOR_IDENTITY_TOKEN,
  COLLECTOR_USER_AGENT,
  firecrawlRequestHeaders,
} from './identity';

describe('collector identity', () => {
  it('uses one identity token for every retrieval path', () => {
    expect(COLLECTOR_IDENTITY_TOKEN).toBe('Policai/1.0 (+policai.org)');
    expect(COLLECTOR_USER_AGENT).toBe(
      `Mozilla/5.0 (compatible; ${COLLECTOR_IDENTITY_TOKEN})`,
    );
  });

  it('appends the identity token to the Chrome user agent', () => {
    const userAgent = browserUserAgent('149.0.0.0');
    expect(userAgent).toMatch(
      /^Mozilla\/5\.0 \(.+\) AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/149\.0\.0\.0 Safari\/537\.36 Policai\/1\.0 \(\+policai\.org\)$/,
    );
    expect(userAgent).not.toContain('Headless');
  });

  it('always supplies the declared identity to Firecrawl', () => {
    expect(firecrawlRequestHeaders()['User-Agent']).toContain(COLLECTOR_IDENTITY_TOKEN);
  });
});
