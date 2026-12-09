import { describe, expect, it } from 'vitest';
import { escapeXml } from './xml';

describe('escapeXml', () => {
  it.each([
    ['&', '&amp;'],
    ['<', '&lt;'],
    ['>', '&gt;'],
    ['"', '&quot;'],
    ["'", '&apos;'],
  ] as const)('escapes %j as %j', (input, expected) => {
    expect(escapeXml(input)).toBe(expected);
  });

  it('escapes ampersands before the entities they appear in so no marker is re-escaped', () => {
    expect(escapeXml(`a & b < c > d "e" f'g`)).toBe(
      'a &amp; b &lt; c &gt; d &quot;e&quot; f&apos;g',
    );
  });

  it('treats an already entity-like input as plain text and escapes its ampersand', () => {
    expect(escapeXml('&amp;')).toBe('&amp;amp;');
    expect(escapeXml('AT&T')).toBe('AT&amp;T');
  });

  it('leaves text without special characters untouched', () => {
    const plain = 'Privacy Act 2024 (Cth) — OAIC guidance v1.2';
    expect(escapeXml(plain)).toBe(plain);
  });

  it('returns an empty string unchanged', () => {
    expect(escapeXml('')).toBe('');
  });

  it('leaves no raw quote, angle or stray ampersand for attribute and text contexts', () => {
    const escaped = escapeXml(`He said "it's <b>big</b> & heavy" > 5`);
    expect(escaped).not.toMatch(/[<>"']/);
    expect(escaped.replace(/&(amp|lt|gt|quot|apos);/g, '')).not.toContain('&');
  });
});